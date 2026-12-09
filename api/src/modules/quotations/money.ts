import { z } from 'zod';
import { digitsOf } from '../shared.ts';

/**
 * Exact quotation arithmetic. Amounts are integers in their currency's smallest unit; quantities,
 * exchange rates and markups are decimal strings, as Postgres keeps them, read into scaled
 * integers. Nothing passes through a float, and each result rounds half up once.
 */

/** Up to 3 decimals: 1.5 nights. */
export const DecimalQuantity = z
  .string()
  .trim()
  .regex(/^\d{1,11}(\.\d{1,3})?$/, 'a number with up to 3 decimals')
  .refine((value) => Number(value) > 0, 'more than 0');

/** Selling currency per unit of the line's currency, up to 8 decimals. Entered, never looked up. */
export const ExchangeRate = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,8})?$/, 'a rate with up to 8 decimals')
  .refine((value) => Number(value) > 0, 'more than 0');

/** A percent with up to 2 decimals, 0 to 1000. */
export const Markup = z
  .string()
  .trim()
  .regex(/^\d{1,4}(\.\d{1,2})?$/, 'a percent with up to 2 decimals')
  .refine((value) => Number(value) <= 1000, 'at most 1000');

/** `"1.5"` at scale 3 → 1500n. */
const scaled = (value: string, scale: number) => {
  const [whole = '0', fraction = ''] = value.split('.');

  return BigInt(`${whole}${fraction.padEnd(scale, '0').slice(0, scale)}`);
};

/** numerator ÷ denominator for non-negative integers, rounded half up. */
const halfUp = (numerator: bigint, denominator: bigint) =>
  (numerator * 2n + denominator) / (denominator * 2n);

const QUANTITY_SCALE = 3;
const RATE_SCALE = 8;
const PERCENT_SCALE = 2;

/**
 * A line's cost in the selling currency: quantity × unit cost × rate, moved between the two
 * currencies' smallest units (₮ has 2 decimals, ¥ none).
 */
export const lineCost = (line: {
  quantity: string;
  unitCost: number;
  exchangeRate: string;
  currency: string;
  sellingCurrency: string;
}) => {
  const shift = digitsOf(line.sellingCurrency) - digitsOf(line.currency);

  const numerator =
    scaled(line.quantity, QUANTITY_SCALE) *
    BigInt(line.unitCost) *
    scaled(line.exchangeRate, RATE_SCALE) *
    10n ** BigInt(Math.max(shift, 0));

  const denominator = 10n ** BigInt(QUANTITY_SCALE + RATE_SCALE + Math.max(-shift, 0));

  return Number(halfUp(numerator, denominator));
};

/** The selling price: the cost plus the markup percent. */
export const withMarkup = (cost: number, markupPercent: string) => {
  const hundred = 100n * 10n ** BigInt(PERCENT_SCALE);

  return Number(halfUp(BigInt(cost) * (hundred + scaled(markupPercent, PERCENT_SCALE)), hundred));
};

/**
 * The total spread over every traveller, rounded half up: an average to compare options by, not
 * what any one traveller pays. The total is the price.
 */
export const averageOf = (total: number, travellers: number) =>
  travellers > 0 ? Number(halfUp(BigInt(total), BigInt(travellers))) : 0;

/** Margin as a percent of the selling price, to 2 decimals, half up: `"20.00"`. */
export const marginPercent = (cost: number, selling: number) => {
  if (selling <= 0) return '0.00';

  const hundredths = halfUp(BigInt(selling - cost) * 10_000n, BigInt(selling));

  return `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, '0')}`;
};
