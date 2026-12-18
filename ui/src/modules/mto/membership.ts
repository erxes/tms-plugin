import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/** How often the company's MTO membership is asked for again. */
const REFRESH_MS = 5 * 60 * 1000;

export const MTO_REGISTRATION_PATH = '/tms/mto/registration';

/** The company's MTO membership: its members' pages stay locked until `active`. */
export const useMtoMembership = () =>
  useQuery({
    ...orpc.mto.membership.queryOptions(),
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
    retry: false,
  });

export const useLocks = () => {
  const { data } = useMtoMembership();

  return { mtoConnected: data?.connected === true };
};
