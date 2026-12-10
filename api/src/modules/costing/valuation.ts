import { type SQL, sql } from 'drizzle-orm';
import { costs } from '#/db/schema/operations.ts';
import { CURRENCIES, digitsOf } from '../shared.ts';

const digitsCases = sql.raw(
  CURRENCIES.filter((code) => digitsOf(code) !== 2)
    .map((code) => `when '${code}' then ${digitsOf(code)}`)
    .join(' '),
);

const digitsIn = (currency: SQL) => sql`(case ${currency} ${digitsCases} else 2 end)`;

/** PostgreSQL numeric arithmetic rounds half up once per nonnegative line, before summing. */
export const costValuation = (tourCurrency: SQL) => {
  const scale = sql`power(10::numeric, ${digitsIn(tourCurrency)} - ${digitsIn(sql`${costs.currency}`)})`;
  const planned = sql<number>`round(${costs.plannedQuantity} * ${costs.plannedUnitCost} * ${costs.exchangeRate} * ${scale})`;

  const actual = sql<number | null>`round(${costs.actualQuantity} * ${costs.actualUnitCost} *
    coalesce(${costs.actualExchangeRate}, ${costs.exchangeRate}) * ${scale})`;

  // Older rows used one rate for both amounts. Retain that basis when displaying their totals.
  const review = sql<boolean>`((${costs.currency} <> ${tourCurrency} or ${costs.exchangeRate} <> 1)
    and (not ${costs.plannedRateVerified}
      or (${costs.actualQuantity} is not null and ${costs.actualExchangeRate} is null)))`;

  return { planned, actual, review };
};
