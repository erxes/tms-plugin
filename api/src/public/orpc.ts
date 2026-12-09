import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import { withOrg } from '#/db/client.ts';
import type { ApiScope } from '#/db/schema/catalog.ts';
import { type Caller, memberOf, type Plan } from './caller.ts';

/**
 * `customer`: the traveller signed in on the website, when it sends their token. `guestKey`: the
 * `X-Booking-Key` header, a guest's key to their hold or booking.
 */
const base = os.$context<{
  caller: Caller;
  plan: Plan;
  customer: CustomerSignIn | null;
  guestKey: string | null;
}>();

const allowed = (caller: Caller, plan: Plan, scopes: ApiScope[], change: boolean) => {
  const missing = scopes.find((scope) => !caller.scopes.includes(scope));

  if (missing) {
    throw new ORPCError('FORBIDDEN', {
      message: `This channel's portal needs the ${missing} scope`,
    });
  }

  const member = memberOf(caller, plan);

  if (change && !member.canChange()) {
    throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
  }

  return member;
};

const inOrg = (scopes: ApiScope[], change: boolean) =>
  base.middleware(({ context: { caller, plan }, next }) => {
    const member = allowed(caller, plan, scopes, change);

    return withOrg(caller.orgId, async (tx) =>
      next({ context: { tx, member, channelId: caller.channelId } }),
    );
  });

export const fetches = (scope: ApiScope) => base.use(inOrg([scope], false));

export const changes = (...scopes: ApiScope[]) => base.use(inOrg(scopes, true));

const outsideTx = (scopes: ApiScope[], change: boolean) =>
  base.use(({ context: { caller, plan }, next }) =>
    next({
      context: { member: allowed(caller, plan, scopes, change), channelId: caller.channelId },
    }),
  );

/** A change that calls core: no transaction is open. */
export const callsCore = (...scopes: ApiScope[]) => outsideTx(scopes, true);

/** A read from core: no transaction is open, and a read-only plan may still read. */
export const readsCore = (...scopes: ApiScope[]) => outsideTx(scopes, false);
