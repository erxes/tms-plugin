import type { Tx } from '#/db/client.ts';
import type { CancellationTier } from '#/db/schema/catalog.ts';
import { dayIn, daysBetween } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import type { BookingRow } from './model.ts';

// What a booking's cancellation refunds, by the policy it was sold with: the share for how many
// days ahead it is cancelled, of what was paid, less what was refunded already.

/** The refund share the policy gives `daysBefore` days ahead: the first tier reached, most days first. */
export const refundPercent = (policy: CancellationTier[], daysBefore: number) =>
  policy
    .toSorted((a, b) => b.daysBefore - a.daysBefore)
    .find((tier) => daysBefore >= tier.daysBefore)?.refundPercent ?? 0;

const shareOf = (booking: BookingRow, startDate: string) => {
  if (!booking.cancelledAt) return 0;

  if (booking.refundPercent !== null) return booking.refundPercent;

  return refundPercent(
    booking.cancellationPolicy,
    Math.floor((Date.parse(`${startDate}T00:00:00Z`) - booking.cancelledAt.getTime()) / 86_400_000),
  );
};

const roundedShare = (amount: number, percent: number) =>
  Number((BigInt(amount) * BigInt(percent) + 50n) / 100n);

export const refundAuthorized = (booking: BookingRow, startDate: string) =>
  roundedShare(booking.paidAmount, shareOf(booking, startDate));

export const refundDue = (booking: BookingRow, startDate: string) =>
  Math.max(refundAuthorized(booking, startDate) - booking.refundedAmount, 0);

/**
 * What cancelling the booking today would refund, by its policy: the share, and that share of
 * what is paid less what is refunded already. An estimate: the office works it out again when it
 * cancels.
 */
export const refundEstimate = async (tx: Tx, booking: BookingRow, startDate: string) => {
  const percent = refundPercent(
    booking.cancellationPolicy,
    daysBetween(dayIn(await timezoneOf(tx)), startDate),
  );

  return {
    percent,
    amount: Math.max(roundedShare(booking.paidAmount, percent) - booking.refundedAmount, 0),
  };
};
