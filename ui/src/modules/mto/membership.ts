import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/** How often the company's MTO membership is asked for again. */
const REFRESH_MS = 5 * 60 * 1000;

/** The company's MTO membership; its members' pages stay locked until `active`. */
export const useMtoMembership = (enabled = true) =>
  useQuery({
    ...orpc.mto.membership.queryOptions(),
    enabled,
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
