import { boolean, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { bankTransferAccount, base, NO_DEPOSIT, paymentTerms, table } from '../table.ts';
import {
  type CancellationTier,
  CONTENT_LANGUAGES,
  PASSENGER_DETAILS,
  STANDARD_CHECKLIST,
} from './catalog.ts';

/** One row per organisation. */
export const settings = table(
  'settings',
  {
    ...base(),
    bookingPrefix: text().notNull().default('TB'),
    nextBookingNumber: integer().notNull().default(1),
    /** How long a hold keeps seats when none is asked for. */
    holdMinutes: integer().notNull().default(30),
    salesCloseHours: integer(),
    /** Retired: `payment_terms` holds the deposit. Nothing reads or writes it. */
    depositPercent: integer().notNull().default(0),
    paymentTerms: paymentTerms().notNull().default(NO_DEPOSIT),
    /** Cancel a booking that hasn't left this many days after a payment it missed; null: never. */
    cancelUnpaidAfterDays: integer(),
    confirmNeedsDeposit: boolean().notNull().default(false),
    /** Whether a new infant passenger takes a departure seat. Existing passengers keep theirs. */
    infantsTakeSeats: boolean().notNull().default(true),
    /** Offer freed seats to the waitlist on their own; off: members offer from the departure. */
    waitlistAutoOffer: boolean().notNull().default(true),
    /** How long a waitlist offer holds its seats. */
    waitlistOfferHours: integer().notNull().default(24),
    confirmNeedsDetails: text({ enum: PASSENGER_DETAILS }).array().notNull().default([]),
    readinessChecklist: text().array().notNull().default(STANDARD_CHECKLIST),
    bookingCancelReasons: text()
      .array()
      .notNull()
      .default([
        'Аялагч төлөвлөгөөгөө өөрчилсөн',
        'Өвчтэй болсон',
        'Виз олгоогүй',
        'Андуурч захиалсан',
      ]),
    departureCancelReasons: text()
      .array()
      .notNull()
      .default([
        'Аялагч хүрэлцээгүй',
        'Цаг агаар',
        'Хөтөч эсвэл тээврийн хэрэгсэл боломжгүй',
        'Зам эсвэл байгалийн цогцолбор хаалттай',
      ]),
    defaultCurrency: text(),
    /** The language new tours are written in. */
    contentLanguage: text({ enum: CONTENT_LANGUAGES }).notNull().default('mn'),
    timezone: text().notNull().default('UTC'),
    defaultCancellationPolicy: jsonb().$type<CancellationTier[]>().notNull().default([]),
    notifications: jsonb().$type<Record<string, unknown>[]>().notNull().default([]),
    /**
     * The payment accounts (core's gateway ids) bookings are paid through, in the order travellers
     * see them, unless the booking's channel has its own; empty: the organisation's default gateway.
     */
    paymentGatewayIds: text().array().notNull().default([]),
    /** The eBarimt config in core that issues the receipts; null: the organisation's default. */
    ebarimtId: text(),
    /**
     * The bank account travellers may transfer to, unless the booking's channel has its own;
     * null: none.
     */
    bankTransfer: bankTransferAccount(),
    /**
     * The languages tours are translated into besides the one they are written in, such as
     * `{zh,de}` (`tms_translations`); empty: none.
     */
    languages: text().array().notNull().default([]),
  },
  (t) => [uniqueIndex('tms_settings_org_key').on(t.orgId)],
);
