import { ORPCError, os } from '@orpc/server';
import { withOrg } from '#/db/client.ts';
import type { ApiScope } from '#/db/schema/distribution.ts';
import { type Caller, memberOf, type Plan } from './caller.ts';

const base = os.$context<{ caller: Caller; plan: Plan }>();

const inOrg = (scopes: ApiScope[], change: boolean) =>
  base.middleware(({ context: { caller, plan }, next }) => {
    const missing = scopes.find((scope) => !caller.scopes.includes(scope));

    if (missing) {
      throw new ORPCError('FORBIDDEN', { message: `This key needs the ${missing} scope` });
    }

    const member = memberOf(caller, plan);

    if (change && !member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
    }

    return withOrg(caller.orgId, async (tx) =>
      next({ context: { tx, member, channelId: caller.channelId } }),
    );
  });

export const fetches = (scope: ApiScope) => base.use(inOrg([scope], false));

export const changes = (...scopes: ApiScope[]) => base.use(inOrg(scopes, true));
