import { useQuery } from '@tanstack/react-query';
import { inMto, type NavLink } from '~/lib/nav.ts';
import { orpc } from '~/orpc.ts';

/** How often the company's MTO membership is asked for again. */
const REFRESH_MS = 5 * 60 * 1000;

export const MTO_REGISTRATION_PATH = '/tms/mto';

/**
 * The company's MTO membership: its members' pages stay locked until `active`, and the rest of
 * Tours while `locked` (erxes.io's Starter tier without an active membership).
 */
export const useMtoMembership = () =>
  useQuery({
    ...orpc.mto.membership.queryOptions(),
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
  });

/**
 * Whether Tours outside the МТО group is locked, and which sidebar links show a lock; `checking`
 * until the API first answers.
 */
export const useLocks = () => {
  const { data, isPending } = useMtoMembership();
  const appLocked = data?.locked === true;

  return {
    appLocked,
    checking: isPending,
    isLocked: ({ path, mtoPage }: NavLink) =>
      mtoPage ? data?.active !== true : appLocked && !inMto(path),
  };
};
