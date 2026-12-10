import { z } from 'zod';
import { Currency, refuse } from '../shared.ts';

export const RateFields = {
  exchangeRate: z
    .number()
    .positive()
    .max(1_000_000)
    .refine((rate) => Number(rate.toFixed(8)) === rate, 'a rate with up to 8 decimals')
    .describe('Units of the tour currency per one unit of the cost currency')
    .optional(),
  rateFromCurrency: Currency.optional(),
  rateToCurrency: Currency.optional(),
};

interface RateInput {
  exchangeRate?: number;
  rateFromCurrency?: string;
  rateToCurrency?: string;
}

export const rateFor = (input: RateInput, from: string, to: string) => {
  if (
    (input.rateFromCurrency !== undefined || input.rateToCurrency !== undefined) &&
    (input.rateFromCurrency !== from || input.rateToCurrency !== to)
  ) {
    throw refuse('BAD_REQUEST', 'Enter the rate in {{to}} per 1 {{from}}.', { to, from });
  }

  if (from === to) {
    if (input.exchangeRate !== undefined && input.exchangeRate !== 1)
      throw refuse('BAD_REQUEST', 'A same-currency rate must be 1.');

    return 1;
  }

  if (input.exchangeRate === undefined)
    throw refuse('BAD_REQUEST', 'Enter the rate in {{to}} per 1 {{from}}.', { to, from });

  return input.exchangeRate;
};
