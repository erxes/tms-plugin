import { ORPCError } from '@orpc/client';
import type { SiteRequest } from '../context.ts';
import { datesOf } from '../format.ts';
import type { Language } from '../languages.ts';
import { bookingView, waysToPay } from '../checkout/bookingView.server.ts';
import { payWith } from '../checkout/pay.server.ts';
import { bookingParts } from './bookingParts.server.ts';

// One of the signed-in traveller's bookings, by its number (`/me/bookings/{number}`): the trip as
// sold, day by day, who travels by name, and what is left to pay. Another traveller's is a 404.

/** The booking now; with an invoice open, as core says it stands. Null: not the traveller's. */
export const myBooking = async (visit: SiteRequest, number: string, language: Language) => {
  const me = visit.guest(null).me.bookings;

  try {
    const first = await me.get({ number, language });

    const booking = first.payments.some((payment) => payment.status === 'pending')
      ? await me.refreshPayments({ number, language })
      : first;

    const [tour, ways] = await Promise.all([
      visit.tms.tours.get({ id: booking.tourId, language }).catch(() => null),
      booking.toPay > 0 && booking.status !== 'cancelled'
        ? waysToPay(visit, null)
        : { gateways: [], bankTransfer: false },
    ]);

    return {
      booking: {
        ...bookingView(booking, tour, language),
        dates: datesOf(booking.startDate, booking.endDate, language),
      },
      programme: {
        itinerary: booking.itinerary,
        dayPictures: booking.dayPictures,
        itineraryLanguage: booking.itineraryLanguage,
        itineraryFallback: booking.itineraryFallback,
      },
      ways,
      ...(await bookingParts(visit, number, booking.currency, language)),
    };
  } catch (error) {
    if (error instanceof ORPCError && error.status === 404) return null;

    throw error;
  }
};

/** Pays one of their bookings: online through `/me`, or by bank transfer. */
export const payMine = (
  visit: SiteRequest,
  request: Request,
  number: string,
  language: Language,
) => {
  const me = visit.guest(null).me.bookings;

  return payWith(visit, request, language, {
    currency: async () => (await me.get({ number })).currency,
    transfer: async (part) => me.bankTransfer({ number, part }),
    pay: async (part, gatewayId, returnUrl) => me.pay({ number, part, gatewayId, returnUrl }),
    back: `${visit.site.origin}/${language}/account/bookings/${encodeURIComponent(number)}?returned=1`,
  });
};
