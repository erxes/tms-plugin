import type { Outputs } from '~/lib/api.ts';
import { itemsOf } from '~/lib/form.ts';
import { type RefundRow, rowsOf, tiersOf } from '~/components/RefundRules.tsx';
import { type LineRow, linesOf, textsOf } from '~/components/LineList.tsx';
import { draftOf, type TermsDraft, termsOf } from '~/components/PaymentTerms.tsx';

export type Settings = Outputs['settings']['get'];

export type Detail = Settings['confirmNeedsDetails'][number];

export type NoticeRule = Settings['notifications'][number];

export type NoticeKey = NoticeRule['notice'];

const HOLD_UNITS = { minutes: 1, hours: 60, days: 60 * 24 } as const;

export type HoldUnit = keyof typeof HOLD_UNITS;

export const MAX_HOLD_MINUTES = 60 * 24 * 14;

export interface Values {
  bookingPrefix: string;
  nextBookingNumber: string;
  holdAmount: string;
  holdUnit: HoldUnit;
  salesCloseHours: string;
  paymentTerms: TermsDraft;
  cancelUnpaidAfterDays: string;
  confirmNeedsDeposit: boolean;
  infantsTakeSeats: boolean;
  confirmNeedsDetails: Detail[];
  readinessChecklist: LineRow[];
  bookingCancelReasons: LineRow[];
  departureCancelReasons: LineRow[];
  timezone: string;
  defaultCurrency: string;
  contentLanguage: 'mn' | 'en';
  /** Comma-separated codes, such as `zh, de`. */
  languages: string;
  refunds: RefundRow[];
  notifications: NoticeRule[];
  waitlistAutoOffer: boolean;
  waitlistOfferHours: string;
}

const holdOf = (minutes: number): { holdAmount: string; holdUnit: HoldUnit } => {
  if (minutes % HOLD_UNITS.days === 0) {
    return { holdAmount: String(minutes / HOLD_UNITS.days), holdUnit: 'days' };
  }

  if (minutes % HOLD_UNITS.hours === 0) {
    return { holdAmount: String(minutes / HOLD_UNITS.hours), holdUnit: 'hours' };
  }

  return { holdAmount: String(minutes), holdUnit: 'minutes' };
};

export const holdMinutesOf = (values: Pick<Values, 'holdAmount' | 'holdUnit'>) =>
  Number(values.holdAmount) * HOLD_UNITS[values.holdUnit];

/** Amounts in the terms are in the default currency, or tögrög without one. */
export const currencyOf = (currency: string | null) => currency || 'MNT';

export const valuesOf = (settings: Settings): Values => ({
  bookingPrefix: settings.bookingPrefix,
  nextBookingNumber: String(settings.nextBookingNumber),
  ...holdOf(settings.holdMinutes),
  salesCloseHours: settings.salesCloseHours === null ? '' : String(settings.salesCloseHours),
  paymentTerms: draftOf(settings.paymentTerms, currencyOf(settings.defaultCurrency)),
  cancelUnpaidAfterDays:
    settings.cancelUnpaidAfterDays === null ? '' : String(settings.cancelUnpaidAfterDays),
  confirmNeedsDeposit: settings.confirmNeedsDeposit,
  infantsTakeSeats: settings.infantsTakeSeats,
  confirmNeedsDetails: settings.confirmNeedsDetails,
  readinessChecklist: linesOf(settings.readinessChecklist),
  bookingCancelReasons: linesOf(settings.bookingCancelReasons),
  departureCancelReasons: linesOf(settings.departureCancelReasons),
  timezone: settings.timezone,
  defaultCurrency: settings.defaultCurrency ?? '',
  contentLanguage: settings.contentLanguage,
  languages: settings.languages.join(', '),
  refunds: rowsOf(settings.defaultCancellationPolicy),
  notifications: settings.notifications,
  waitlistAutoOffer: settings.waitlistAutoOffer,
  waitlistOfferHours: String(settings.waitlistOfferHours),
});

export const changesOf = (values: Values, numberChanged: boolean) => ({
  bookingPrefix: values.bookingPrefix.trim(),
  nextBookingNumber: numberChanged ? Number(values.nextBookingNumber) : undefined,
  holdMinutes: holdMinutesOf(values),
  salesCloseHours: values.salesCloseHours.trim() ? Number(values.salesCloseHours) : null,
  paymentTerms: termsOf(values.paymentTerms, currencyOf(values.defaultCurrency)),
  cancelUnpaidAfterDays: values.cancelUnpaidAfterDays.trim()
    ? Number(values.cancelUnpaidAfterDays)
    : null,
  confirmNeedsDeposit: values.confirmNeedsDeposit,
  infantsTakeSeats: values.infantsTakeSeats,
  confirmNeedsDetails: values.confirmNeedsDetails,
  readinessChecklist: textsOf(values.readinessChecklist),
  bookingCancelReasons: textsOf(values.bookingCancelReasons),
  departureCancelReasons: textsOf(values.departureCancelReasons),
  timezone: values.timezone,
  defaultCurrency: values.defaultCurrency || null,
  contentLanguage: values.contentLanguage,
  languages: [...new Set(itemsOf(values.languages.toLowerCase()))],
  defaultCancellationPolicy: tiersOf(values.refunds),
  notifications: values.notifications,
  waitlistAutoOffer: values.waitlistAutoOffer,
  waitlistOfferHours: Number(values.waitlistOfferHours),
});

export const bookingNumber = (prefix: string, next: string) =>
  `${prefix.trim() || 'TB'}-${String(Number(next) || 1).padStart(6, '0')}`;

export const MAX_CLOSE_HOURS = 24 * 90;

export const MAX_OFFER_HOURS = 24 * 14;
