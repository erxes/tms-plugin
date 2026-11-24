import { useQuery } from '@tanstack/react-query';
import { getPluginRuntime } from 'erxes-ui';
import { PLUGIN } from '~/orpc.ts';

/**
 * Where a channel's apps and server call: `/portal/v1` beside the plugin's `/api`, from the API
 * address core gives the plugin (`http://tms:3399/api` serves `http://tms:3399/portal/v1`).
 */
const portalApiAddress = (apiUrl: string) =>
  `${apiUrl.replace(/\/+$/, '').replace(/\/api$/, '')}/portal/v1`;

/** The portal API's address, from the plugin's manifest. */
export const usePortalApiAddress = () =>
  useQuery({
    queryKey: [PLUGIN, 'portalApiAddress'],
    queryFn: async () => {
      const session = await getPluginRuntime()?.session(PLUGIN);

      return portalApiAddress(session?.apiUrl ?? window.location.origin);
    },
    staleTime: Number.POSITIVE_INFINITY,
  }).data;

/** Where customers sign in: core's, which serves this page, so the browser's origin. */
export const customerSignInAddress = () => `${window.location.origin}/core/v1/portal/auth`;
