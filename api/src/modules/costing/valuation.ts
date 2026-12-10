import { type SQL, sql } from 'drizzle-orm';
import { costs } from '#/db/schema/operations.ts';
import { CURRENCIES, digitsOf } from '../shared.ts';

const digitsCases = sql.raw(
  CURRENCIES.filter((code) => digitsOf(code) !== 2)
    .map((code) => `when '${code}' then ${digitsOf(code)}`)
    .join(' '),
);

const digitsIn = (currency: SQL) => sql`(case ${currency} ${digitsCases} else 2 end)`;

/** Each nonnegative amount is rounded half up once in the destination's minor units. */
export const convertMinor = (amount: SQL, from: SQL, to: SQL, rate: SQL) =>
  sql<number>`round(${amount} * ${rate} * power(10::numeric, ${digitsIn(to)} - ${digitsIn(from)}))`;

export const costValuation = (tourCurrency: SQL) => {
  const from = sql`${costs.currency}`;

  const planned = convertMinor(
    sql`(${costs.plannedQuantity} * ${costs.plannedUnitCost})`,
    from,
    tourCurrency,
    sql`${costs.exchangeRate}`,
  );

  const actual = sql<number | null>`${convertMinor(
    sql`(${costs.actualQuantity} * ${costs.actualUnitCost})`,
    from,
    tourCurrency,
    sql`coalesce(${costs.actualExchangeRate}, ${costs.exchangeRate})`,
  )}`;

  // Older rows used one rate for both amounts. Retain that basis when displaying their totals.
  const review = sql<boolean>`((${costs.currency} <> ${tourCurrency} or ${costs.exchangeRate} <> 1)
    and (not ${costs.plannedRateVerified}
      or (${costs.actualQuantity} is not null and ${costs.actualExchangeRate} is null)))`;

  return { planned, actual, review };
};
