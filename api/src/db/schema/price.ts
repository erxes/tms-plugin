import { z } from 'zod';
import { PRICING_MODES } from './catalog.ts';

/** What a priced line is when its label is not a rule's own: the UI words it in the member's language. */
export const PRICE_LINE_KEYS = ['agreed_price'] as const;

export const PriceLine = z.object({
  /** In English, for whoever reads the snapshot as text; `labelKey` says what it is. */
  label: z.string(),
  labelKey: z.enum(PRICE_LINE_KEYS).optional(),
  /** What the line refers to, in no language: `E-10 · #1 · v2` for a quotation. */
  reference: z.string().optional(),
  passengerType: z.string(),
  quantity: z.int(),
  unitPrice: z.int(),
  amount: z.int(),
  ruleId: z.string(),
  /** Set on an add-on's line; the tour's own lines have none. */
  addonId: z.string().optional(),
});

/** What a booking's price was made of when it was quoted. */
export const PriceSnapshot = z.object({
  /** How the tour was priced; missing on bookings priced before pricing modes, all per person. */
  pricingMode: z.enum(PRICING_MODES).optional(),
  lines: z.array(PriceLine),
  subtotal: z.int(),
  discount: z.int(),
  /** A promo code's terms and what it took off, after the discount. */
  promotion: z
    .object({
      promotionId: z.string(),
      code: z.string(),
      percent: z.int().nullable(),
      /** An amount-off code's face value; it takes no more than is left. */
      faceAmount: z.int().nullable(),
      amount: z.int(),
    })
    .optional(),
  total: z.int(),
  commissionPercent: z.number(),
  commission: z.int(),
  quotedAt: z.string(),
});

export type PriceSnapshot = z.infer<typeof PriceSnapshot>;
