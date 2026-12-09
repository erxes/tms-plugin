import type { Inputs, Quotation } from '~/lib/api.ts';

export type Line = Quotation['lines'][number];

export type LineInput = Inputs['quotations']['saveLines']['lines'][number];

/** A saved line as the API takes it back: its amount, currency and rate as they are. */
export const inputOf = (line: Line): LineInput => ({
  kind: line.kind,
  supplierId: line.supplierId,
  serviceId: line.serviceId,
  dayNumber: line.dayNumber,
  description: line.description,
  quantity: line.quantity,
  unitCost: line.unitCost,
  currency: line.currency,
  exchangeRate: line.exchangeRate ?? undefined,
});

/** A rate as typed, without the trailing zeros the database pads it with: `0.00029`, `3450`. */
export const rateText = (rate: string) => (rate.includes('.') ? rate.replace(/\.?0+$/, '') : rate);
