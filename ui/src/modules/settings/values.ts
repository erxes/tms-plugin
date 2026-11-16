import type { Outputs } from '~/lib/api.ts';
import { type RefundRow, rowsOf, tiersOf } from '~/components/RefundRules.tsx';

export type Settings = Outputs['settings']['get'];

const HOLD_UNITS = { minutes: 1, hours: 60, days: 60 * 24 } as const;

export type HoldUnit = keyof typeof HOLD_UNITS;

export const MAX_HOLD_MINUTES = 60 * 24 * 14;

export interface Values {
  bookingPrefix: string;
  nextBookingNumber: string;
  holdAmount: string;
  holdUnit: HoldUnit;
  timezone: string;
  defaultCurrency: string;
  refunds: RefundRow[];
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
  timezone: settings.timezone,
  defaultCurrency: settings.defaultCurrency ?? '',
  refunds: rowsOf(settings.defaultCancellationPolicy),
});

export const changesOf = (values: Values, saved: Settings) => ({
  bookingPrefix: values.bookingPrefix.trim(),
  nextBookingNumber:
    Number(values.nextBookingNumber) === saved.nextBookingNumber
      ? undefined
      : Number(values.nextBookingNumber),
  holdMinutes: holdMinutesOf(values),
  timezone: values.timezone,
  defaultCurrency: values.defaultCurrency || null,
  defaultCancellationPolicy: tiersOf(values.refunds),
});

export const bookingNumber = (prefix: string, next: string) =>
  `${prefix.trim() || 'TB'}-${String(Number(next) || 1).padStart(6, '0')}`;
