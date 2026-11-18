import type { PluginMember } from '@erxes/plugin-sdk';
import { os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { refuse } from '#/modules/shared.ts';

/** server.ts has verified the session token: `context.member` is the signed-in member. */
const base = os.$context<{ member: PluginMember }>();

export const allowed = (member: PluginMember, action: Permission, change: boolean) => {
  if (!member.can(action)) {
    throw refuse('FORBIDDEN', 'You need the {{action}} permission', { action });
  }

  if (change && !member.canChange()) {
    throw refuse('FORBIDDEN', 'Read-only: this plugin left your plan');
  }
};

const inOrg = (actions: Permission[], change: boolean) =>
  base.middleware(({ context: { member }, next }) => {
    for (const action of actions) allowed(member, action, change);

    return withOrg(member.orgId, async (tx) => next({ context: { tx } }));
  });

/** A read: the member holds every action; `context.tx` is their organisation's transaction. */
export const reads = (...actions: [Permission, ...Permission[]]) => base.use(inOrg(actions, false));

/** A change: like `reads`, and refused while the organisation is read-only. */
export const writes = (...actions: [Permission, ...Permission[]]) => base.use(inOrg(actions, true));

/** Any signed-in member, with no transaction: for what the member may do. */
export const signedIn = base;

const outsideTx = (action: Permission, change: boolean) =>
  base.use(({ context: { member }, next }) => {
    allowed(member, action, change);

    return next();
  });

/** A read from core: no transaction is open, and read-only organisations may still read. */
export const readsCore = (action: Permission) => outsideTx(action, false);

/**
 * A change that calls core: no transaction is open, so the handler runs its
 * own `withOrg` steps around the core call and a failed call rolls nothing back.
 */
export const callsCore = (action: Permission) => outsideTx(action, true);
