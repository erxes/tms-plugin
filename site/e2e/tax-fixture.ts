import { CORE_API_PREFIX } from '@erxes/core-contract';
import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';
import { POSAPI_URL } from './posapi.ts';

/** The pinned SDK contract predates Core's required tax flags for this test fixture. */
export const createTaxFixture = async (context: APIRequestContext, core: string, name: string) => {
  const response = await context.post(`${core}${CORE_API_PREFIX}/ebarimt/configs`, {
    headers: { 'sec-fetch-site': 'same-origin' },
    data: {
      name,
      posApiUrl: POSAPI_URL,
      companyName: 'Gobi Tours E2E',
      merchantTin: '10000000001',
      districtCode: '0101',
      posNo: '1',
      branchNo: '001',
      hasVat: true,
      vatPercent: 10,
      hasCityTax: false,
      cityTaxPercent: 0,
    },
  });

  if (!response.ok())
    throw new Error(`Could not create the eBarimt fixture: HTTP ${response.status()}`);

  return z.object({ id: z.string() }).parse(await response.json()).id;
};
