import { ORPCError } from '@orpc/client';
import { data } from 'react-router';
import { logger } from '../../server/logger.ts';
import type { SiteRequest } from '../context.ts';
import { datesOf } from '../format.ts';
import type { Language } from '../languages.ts';
import { bookingView, waysToPay } from './bookingView.server.ts';
import { jarOf, type Kept } from './jar.server.ts';
import { type PayAnswer, payWith } from './pay.server.ts';

// A booking made in this browser: its confirmation, what is left to pay and how, all as TMS has it
// now. The page reaches it only with the guest key the checkout cookie keeps; a lost or stopped key
// shows how to get help, never a lookup by number and email.

/** The booking this browser keeps by its number, with its key. */
export const keptBooking = (visit: SiteRequest, request: Request, number: string) =>
  jarOf(request, visit.vault).bookings.find((kept) => kept.number === number) ?? null;

/**
 * The booking now. With an invoice open TMS first asks core how it stands, so a payment made a
 * moment ago shows even before core's event reaches TMS. Null: the key no longer opens it.
 */
const bookingNow = async (visit: SiteRequest, kept: Kept) => {
  const guest = visit.guest(kept.key);

  try {
    const booking = await guest.bookings.get({ id: kept.id });

    return booking.payments.some((payment) => payment.status === 'pending')
      ? await guest.bookings.refreshPayments({ id: kept.id })
      : booking;
  } catch (error) {
    if (error instanceof ORPCError && error.status === 404) return null;

    throw error;
  }
};

export const bookingPage = async (
  visit: SiteRequest,
  request: Request,
  number: string,
  language: Language,
) => {
  const kept = keptBooking(visit, request, number);
  const booking = kept && (await bookingNow(visit, kept));

  if (!kept || !booking) return null;

  const [tour, ways, programme] = await Promise.all([
    visit.tms.tours.get({ id: booking.tourId, language }).catch(() => null),
    booking.toPay > 0 ? waysToPay(visit, kept.key) : { gateways: [], bankTransfer: false },
    visit.guest(kept.key).bookings.itinerary({ id: kept.id, language }),
  ]);

  return { booking: bookingView(booking, tour, language), ways, programme };
};

/**
 * Pays a booking this browser keeps, by the way the visitor picked: TMS with the booking's guest
 * key, and the card page sends the payer back to this booking's page.
 */
export const payAction = async (
  visit: SiteRequest,
  request: Request,
  number: string,
  language: Language,
) => {
  const kept = keptBooking(visit, request, number);

  if (!kept) return data<PayAnswer>({ ok: false, problem: 'invalid' });

  const guest = visit.guest(kept.key);

  return payWith(visit, request, language, {
    currency: async () => (await guest.bookings.get({ id: kept.id })).currency,
    transfer: async (part) => guest.bookings.bankTransfer({ id: kept.id, part }),
    pay: async (part, gatewayId, returnUrl) =>
      guest.bookings.pay({ id: kept.id, part, gatewayId, returnUrl }),
    back: `${visit.site.origin}/${language}/bookings/${encodeURIComponent(number)}?returned=1`,
  });
};

/** The bookings this browser keeps, newest first, as TMS has them; a stopped key leaves one out. */
export const keptBookings = async (visit: SiteRequest, request: Request, language: Language) => {
  const kept = jarOf(request, visit.vault).bookings;

  const found = await Promise.all(
    kept.map(async (each) => {
      try {
        const booking = await visit.guest(each.key).bookings.get({ id: each.id });
        const tour = await visit.tms.tours.get({ id: booking.tourId, language }).catch(() => null);

        return {
          number: booking.number,
          tourName: tour?.name ?? booking.tourName,
          startsOn: datesOf(booking.startDate, booking.startDate, language),
          cancelled: booking.status === 'cancelled',
        };
      } catch (error) {
        if (!(error instanceof ORPCError && error.status === 404)) {
          logger.warn({ err: error, site: visit.site.id }, 'a kept booking could not be read');
        }

        return null;
      }
    }),
  );

  return found.filter((booking) => booking !== null);
};
