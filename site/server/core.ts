import {
  CORE_API_PREFIX,
  customerAccountContract,
  customerAuthContract,
} from '@erxes/core-contract';
import { createORPCClient } from '@orpc/client';
import type { ContractRouterClient } from '@orpc/contract';
import type { JsonifiedClient } from '@orpc/openapi-client';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import type { Site } from './config.ts';
import type { PortalTokens } from './tms.ts';

// Core's customer sign-in and account routes, as this site's server calls them: the portal's
// token from its secret key, and the visitor named as a proxy names them. Core limits sign-in codes
// per address, and trusts `X-Forwarded-For` from loopback and private networks: a site server there
// gets each visitor their own limit (docs/site.md). Their browser is named too, so core's list of
// their sessions says which device each is.

const customerContract = { auth: customerAuthContract, account: customerAccountContract };

export type Core = JsonifiedClient<ContractRouterClient<typeof customerContract>>;

/** Core for one visitor; `accessToken` is theirs once signed in, for their own account. */
export const coreFor = (
  site: Site,
  tokens: PortalTokens,
  visitor: { address: string; userAgent: string | undefined },
  accessToken: () => string | null,
): Core =>
  createORPCClient(
    new OpenAPILink(customerContract, {
      url: `${site.coreUrl}${CORE_API_PREFIX}`,
      headers: async () => {
        const customer = accessToken();

        return {
          'x-portal-token': await tokens(site),
          'x-forwarded-for': visitor.address,
          ...(visitor.userAgent && { 'user-agent': visitor.userAgent.slice(0, 500) }),
          ...(customer && { authorization: `Bearer ${customer}` }),
        };
      },
    }),
  );
