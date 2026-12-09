import { logger } from '../../server/logger.ts';
import type { SiteRequest } from '../context.ts';
import { datesOf, moneyOf } from '../format.ts';
import type { Language } from '../languages.ts';

// A booking as its pages show it, from a guest's read (`/bookings/{id}`) or the signed-in
// traveller's (`/me/bookings/{number}`): money and dates written out, no traveller's documents.

/** What the views read of a booking, whichever way TMS answered it. */
export interface Viewable {
  id: string;
  number: string;
  status: string;
  tourId: string;
  tourName: string;
  startDate: string;
  currency: string;
  totalAmount: number;
  paidAmount: number;
  refundedAmount: number;
  toPay: number;
  refundDue: number;
  /** TMS's payment schedule, oldest due first, with what the payments cover of each row. */
  schedule: { kind: string; amount: number; paidAmount: number }[];
  passengers: { id: string; firstName: string; lastName: string; passengerType: string }[];
  payments: { status: string; createdAt: string }[];
}

const ENDED = new Set(['cancelled', 'expired', 'failed']);

/** How the booking stands for payment: TMS's paid total decides, never a link opened. */
const paymentState = (booking: Viewable) => {
  if (booking.toPay <= 0) return 'paid' as const;

  const [latest] = booking.payments.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (latest?.status === 'pending') return 'pending' as const;

  if (latest && ENDED.has(latest.status)) return 'failed' as const;

  return booking.paidAmount > booking.refundedAmount ? ('part' as const) : ('unpaid' as const);
};

const passengersOf = (booking: Viewable) =>
  booking.passengers.map((passenger) => ({
    id: passenger.id,
    name: `${passenger.firstName} ${passenger.lastName}`.trim(),
    type: passenger.passengerType,
  }));

/** What the page shows: no passport, birth date or contact of any traveller. */
export const bookingView = (
  booking: Viewable,
  tour: { name: string; durationDays: number } | null,
  language: Language,
) => {
  const money = (amount: number) => moneyOf(amount, booking.currency, language);
  const deposit = booking.schedule.find((row) => row.kind === 'deposit');
  const depositLeft = deposit ? deposit.amount - deposit.paidAmount : 0;

  return {
    id: booking.id,
    number: booking.number,
    status: booking.status,
    tourId: booking.tourId,
    // The tour's name in the page's language; the booking's own when the tour is off sale.
    tourName: tour?.name ?? booking.tourName,
    startsOn: datesOf(booking.startDate, booking.startDate, language),
    durationDays: tour?.durationDays ?? null,
    passengers: passengersOf(booking),
    total: money(booking.totalAmount),
    paid: money(booking.paidAmount),
    toPay: booking.toPay,
    toPayText: money(booking.toPay),
    // TMS's own figures: the deposit row of its schedule, and what the payments left of it.
    deposit: depositLeft > 0 && depositLeft < booking.toPay ? money(depositLeft) : null,
    depositRequired: deposit ? money(deposit.amount) : null,
    refunded: booking.refundedAmount > 0 ? money(booking.refundedAmount) : null,
    refundDue: booking.refundDue > 0 ? money(booking.refundDue) : null,
    currency: booking.currency,
    payment: paymentState(booking),
  };
};

export type BookingView = ReturnType<typeof bookingView>;

/** The payment accounts and bank transfer the company offers on this site, if any. */
export const waysToPay = async (visit: SiteRequest, key: string | null) => {
  const guest = visit.guest(key);

  const [gateways, transfer] = await Promise.all([
    guest.payments.gateways().catch((error: unknown) => {
      logger.warn({ err: error, site: visit.site.id }, 'no payment accounts from TMS');

      return [];
    }),
    guest.payments.bankTransfer().catch((error: unknown) => {
      logger.warn({ err: error, site: visit.site.id }, 'no bank transfer answer from TMS');

      return { offered: false as const };
    }),
  ]);

  return {
    gateways: gateways.map((gateway) => ({ id: gateway.id, name: gateway.name })),
    bankTransfer: transfer.offered,
  };
};
