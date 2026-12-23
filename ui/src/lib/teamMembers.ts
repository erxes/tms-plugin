import { memberQueries, orpc as core } from '@erxes/core-contract/client';
import type { MemberQueries } from 'erxes-ui';

/** Core's picker searches its loaded options. Reuse the shared first page, then
 * follow the active team cursor so people beyond the first 100 can be picked. */
export const teamMembers: MemberQueries = {
  ...memberQueries,
  team: {
    queryKey: [...memberQueries.team.queryKey, 'all-pages'],
    staleTime: 60_000,
    queryFn: async ({ client, signal }) => {
      let page = await client.query(memberQueries.team);
      const data = [...page.data];

      while (page.pageInfo.hasNextPage && page.pageInfo.endCursor) {
        page = await core.users.list.call(
          { status: 'active', limit: 100, cursor: page.pageInfo.endCursor },
          { signal },
        );
        data.push(...page.data);
      }

      return { data };
    },
  },
};
