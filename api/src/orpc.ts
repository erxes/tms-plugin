import type { PluginMember } from '@erxes/plugin-sdk';
import { checksPermission } from '@erxes/plugin-sdk/openapi';
import { os } from '@orpc/server';
import type { Permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { refuse } from '#/modules/shared.ts';
import { permissionMissing, planRequired, procedureMissing, withinPlan } from '#/modules/tiers.ts';

/** server.ts has verified the session token: `context.member` is the signed-in member. */
const base = os.$context<{ member: PluginMember }>();

/**
 * Every procedure: one of a feature the plan lacks is refused (`modules/tiers.ts`), and the
 * member's `can` refuses what their tier does not include.
 */
const inPlan = base.use(async ({ context: { member }, path, next }) => {
  const tier = procedureMissing(member, path);

  if (tier) throw planRequired(tier);

  return next({ context: { member: withinPlan(member) } });
});

type Actions = [Permission, ...Permission[]];

export const allowed = (member: PluginMember, action: Permission, change: boolean) => {
  const tier = permissionMissing(member, action);

  if (tier) throw planRequired(tier);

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
export const reads = (...actions: Actions) => inPlan.use(inOrg(actions, false));

/** A read whose queries must all see a single database snapshot. */
export const readsSnapshot = (...actions: Actions) => inPlan.use(inOrg(actions, false, true));

/** A change: like `reads`, and refused while the organisation is read-only. */
export const writes = (...actions: Actions) => inPlan.use(inOrg(actions, true));

/** Any signed-in member, with no transaction: the handler checks which of `actions` it needs. */
export const signedIn = (actions: readonly Permission[], change: boolean) =>
  inPlan.use(
    checksPermission(
      base.middleware(({ next }) => next()),
      actions,
      { reads: !change },
    ),
  );

const outsideTx = (actions: Actions, change: boolean) =>
  inPlan.use(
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
