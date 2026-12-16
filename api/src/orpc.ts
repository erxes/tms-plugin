import type { PluginMember } from '@erxes/plugin-sdk';
import { checksPermission } from '@erxes/plugin-sdk/openapi';
import { os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { lockedFor, membershipRequired } from '#/modules/mto/membership.ts';
import { refuse } from '#/modules/shared.ts';

/** What a locked company still calls: MTO's procedures, and who is signed in. */
const openWhenLocked = (path: readonly string[]) =>
  path[0] === 'mto' || path.join('.') === 'settings.me';

/** server.ts has verified the session token: `context.member` is the signed-in member. */
const base = os.$context<{ member: PluginMember }>();

/**
 * Every procedure: a company on the lowest SaaS tier (erxes.io's Free, new.erxes.io's Starter)
 * without an active MTO membership calls only `openWhenLocked` (`modules/mto/membership.ts`).
 */
const unlocked = base.use(async ({ context: { member }, path, next }) => {
  if (!openWhenLocked(path) && (await lockedFor(member))) throw membershipRequired();

  return next();
});

type Actions = [Permission, ...Permission[]];

export const allowed = (member: PluginMember, action: Permission, change: boolean) => {
  if (!member.can(action)) {
    throw refuse('FORBIDDEN', 'You need the {{action}} permission', { action });
  }

  if (change && !member.canChange()) {
    throw refuse('FORBIDDEN', 'Read-only: this plugin left your plan');
  }
};

const inOrg = (actions: Actions, change: boolean, snapshot = false) =>
  checksPermission(
    base.middleware(({ context: { member }, next }) => {
      for (const action of actions) allowed(member, action, change);

      return withOrg(
        member.orgId,
        async (tx) => next({ context: { tx } }),
        snapshot ? { isolationLevel: 'repeatable read', accessMode: 'read only' } : undefined,
      );
    }),
    [actions[0]],
    { reads: !change },
  );

/** A read: the member holds every action; `context.tx` is their organisation's transaction. */
export const reads = (...actions: Actions) => unlocked.use(inOrg(actions, false));

/** A read whose queries must all see a single database snapshot. */
export const readsSnapshot = (...actions: Actions) => unlocked.use(inOrg(actions, false, true));

/** A change: like `reads`, and refused while the organisation is read-only. */
export const writes = (...actions: Actions) => unlocked.use(inOrg(actions, true));

/** Any signed-in member, with no transaction: the handler checks which of `actions` it needs. */
export const signedIn = (actions: readonly Permission[], change: boolean) =>
  unlocked.use(
    checksPermission(
      base.middleware(({ next }) => next()),
      actions,
      { reads: !change },
    ),
  );

const outsideTx = (actions: Actions, change: boolean) =>
  unlocked.use(
    checksPermission(
      base.middleware(({ context: { member }, next }) => {
        for (const action of actions) allowed(member, action, change);

        return next();
      }),
      [actions[0]],
      { reads: !change },
    ),
  );

/** A read from core: no transaction is open, and read-only organisations may still read. */
export const readsCore = (...actions: Actions) => outsideTx(actions, false);

/**
 * A change that calls core: no transaction is open, so the handler runs its
 * own `withOrg` steps around the core call and a failed call rolls nothing back.
 */
export const callsCore = (...actions: Actions) => outsideTx(actions, true);
