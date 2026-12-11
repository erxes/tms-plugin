import { randomUUID } from 'node:crypto';
import type { ExchangeRate } from '@erxes/core-contract';
import { now } from './fake-rows.ts';

const currenciesByOrg = new Map<string, string[]>();
const ratesByOrg = new Map<string, ExchangeRate[]>();

/** Only these currencies have a gateway on core; by default every currency has one. */
export const acceptCurrencies = (orgId: string, currencies: string[]) => {
  currenciesByOrg.set(orgId, currencies);
};

/** Whether core has no gateway for `currency` (MNT when left out). */
export const refuses = (orgId: string, currency = 'MNT') =>
  currenciesByOrg.get(orgId)?.includes(currency) === false;

/** A rate on core's Settings › Exchange rates: `rate` MNT for one `rateCurrency`. */
export const addRate = (orgId: string, rateCurrency: string, rate: number) => {
  const at = now();
  const rates = ratesByOrg.get(orgId) ?? [];

  rates.push({
    id: randomUUID(),
    date: at.slice(0, 10),
    mainCurrency: 'MNT',
    rateCurrency,
    rate,
    createdAt: at,
    updatedAt: at,
  });
  ratesByOrg.set(orgId, rates);
};

export const exchangeRatesOf = (orgId: string) => ({
  getActiveRate: async ({ rateCurrency }: { date: string; rateCurrency: string }) =>
    structuredClone(
      (ratesByOrg.get(orgId) ?? []).findLast((row) => row.rateCurrency === rateCurrency) ?? null,
    ),
});
