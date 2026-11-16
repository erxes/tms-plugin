import type { Outputs } from '~/lib/api.ts';
import { type RefundRow, rowsOf, tiersOf } from '~/components/RefundRules.tsx';
import { type LineRow, linesOf, textsOf } from '~/components/LineList.tsx';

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
  depositPercent: string;
  confirmNeedsDeposit: boolean;
  confirmNeedsDetails: Detail[];
  readinessChecklist: LineRow[];
  bookingCancelReasons: LineRow[];
  departureCancelReasons: LineRow[];
  timezone: string;
  defaultCurrency: string;
  refunds: RefundRow[];
  notifications: NoticeRule[];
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

export const valuesOf = (settings: Settings): Values => ({
  bookingPrefix: settings.bookingPrefix,
  nextBookingNumber: String(settings.nextBookingNumber),
  ...holdOf(settings.holdMinutes),
  salesCloseHours: settings.salesCloseHours === null ? '' : String(settings.salesCloseHours),
  depositPercent: String(settings.depositPercent),
  confirmNeedsDeposit: settings.confirmNeedsDeposit,
  confirmNeedsDetails: settings.confirmNeedsDetails,
  readinessChecklist: linesOf(settings.readinessChecklist),
  bookingCancelReasons: linesOf(settings.bookingCancelReasons),
  departureCancelReasons: linesOf(settings.departureCancelReasons),
  timezone: settings.timezone,
  defaultCurrency: settings.defaultCurrency ?? '',
  refunds: rowsOf(settings.defaultCancellationPolicy),
  notifications: settings.notifications,
});

export const changesOf = (values: Values, numberChanged: boolean) => ({
  bookingPrefix: values.bookingPrefix.trim(),
  nextBookingNumber: numberChanged ? Number(values.nextBookingNumber) : undefined,
  holdMinutes: holdMinutesOf(values),
  salesCloseHours: values.salesCloseHours.trim() ? Number(values.salesCloseHours) : null,
  depositPercent: Number(values.depositPercent),
  confirmNeedsDeposit: values.confirmNeedsDeposit,
  confirmNeedsDetails: values.confirmNeedsDetails,
  readinessChecklist: textsOf(values.readinessChecklist),
  bookingCancelReasons: textsOf(values.bookingCancelReasons),
  departureCancelReasons: textsOf(values.departureCancelReasons),
  timezone: values.timezone,
  defaultCurrency: values.defaultCurrency || null,
  defaultCancellationPolicy: tiersOf(values.refunds),
  notifications: values.notifications,
});

export const bookingNumber = (prefix: string, next: string) =>
  `${prefix.trim() || 'TB'}-${String(Number(next) || 1).padStart(6, '0')}`;

export const MAX_CLOSE_HOURS = 24 * 90;
