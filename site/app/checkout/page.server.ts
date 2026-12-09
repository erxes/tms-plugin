import { ORPCError } from '@orpc/client';
import { logger } from '../../server/logger.ts';
import { attempt, departureOf, type PriceView } from '../catalogue.server.ts';
import type { SiteRequest } from '../context.ts';
import { datesOf } from '../format.ts';
import type { Language } from '../languages.ts';
import { type Checkout, jarOf } from './jar.server.ts';

// The checkout page as the visitor opens or reloads it: the departure and tour from TMS, whether
// this company books online, and the checkout this browser has under way on the departure.

/** Why the page offers no booking, in the order the page checks them. */
export type Closed = 'offline' | 'request' | 'full' | 'closed';

/**
 * The price the departure is published from, as the tour's dates list it: what step 1 shows until
 * TMS prices the group. Null when TMS gives none or doesn't answer; the checkout goes on without it.
 */
const publishedFrom = async (
  visit: SiteRequest,
  departure: { id: string; tourId: string; startDate: string },
  language: Language,
): Promise<PriceView | null> => {
  const listed = await attempt(visit, 'the departure’s price', () =>
    visit.tms.departures.list({
      tourId: departure.tourId,
      from: departure.startDate,
      to: departure.startDate,
      language,
      limit: 20,
    }),
  );

  const found = listed?.items.find((each) => each.id === departure.id);

  return found ? departureOf(found, language).price : null;
};

const departureFor = async (visit: SiteRequest, id: string) => {
  try {
    return await visit.guest(null).departures.get({ id });
  } catch (error) {
    if (error instanceof ORPCError && error.status === 404) return null;

    throw error;
  }
};

/** The hold the checkout keeps, as TMS has it now: TMS's expiry decides, never the page. */
export const heldNow = async (visit: SiteRequest, checkout: Checkout | null) => {
  if (!checkout?.hold) return null;

  try {
    const hold = await visit.guest(checkout.hold.key).holds.get({ id: checkout.hold.id });

    return {
      seats: hold.seats,
      expiresAt: hold.expiresAt,
      live: hold.live,
      /** Booked already: a retry that lost its answer gets that booking again. */
      booked: hold.status === 'confirmed',
    };
  } catch (error) {
    logger.warn({ err: error, site: visit.site.id }, 'the held seats could not be read');

    return {
      seats: checkout.hold.seats,
      expiresAt: checkout.hold.expiresAt,
      live: false,
      booked: false,
    };
  }
};

export type HeldNow = NonNullable<Awaited<ReturnType<typeof heldNow>>>;

/**
 * Why the date takes no booking here. A full date stays open to the browser with a checkout on it:
 * its own held seats may be what filled it, and TMS refuses a new hold if others took them.
 */
const closedOf = (
  booksOnline: boolean,
  pricingMode: string,
  state: 'available' | 'full' | 'closed',
  underWay: boolean,
): Closed | null => {
  if (!booksOnline) return 'offline';

  if (pricingMode === 'on_request') return 'request';

  if (state === 'full' && underWay) return null;

  return state === 'available' ? null : state;
};

/**
 * The page's data: null when TMS doesn't sell the departure on this site (another company's, a
 * tour not published, a date past). Keys stay in the cookie; the page gets what it shows.
 */
export const checkoutPage = async (
  visit: SiteRequest,
  request: Request,
  departureId: string,
  language: Language,
) => {
  const departure = await departureFor(visit, departureId);

  if (!departure) return null;

  const [tour, settings, price] = await Promise.all([
    visit.tms.tours.get({ id: departure.tourId, language }),
    visit.tms.site(),
    publishedFrom(visit, departure, language),
  ]);

  const jar = jarOf(request, visit.vault);
  const checkout = jar.checkout?.departureId === departure.id ? jar.checkout : null;

  const resume = checkout && {
    counts: checkout.counts,
    hold: await heldNow(visit, checkout),
    draft: checkout.draft,
  };

  return {
    departure: {
      id: departure.id,
      dates: datesOf(departure.startDate, departure.endDate, language),
      seats: departure.availableSeats,
      currency: departure.currency,
      /** Published, not quoted: the page calls it a starting price, never the group's total. */
      price,
    },
    tour: {
      id: tour.id,
      name: tour.name,
      durationDays: tour.durationDays,
      picture: tour.images[0] ?? null,
      maxGroupSize: tour.maxGroupSize,
      minGroupSize: tour.minGroupSize,
      perGroup: tour.pricingMode === 'per_group',
      /** What booking agrees to, as the tour publishes it; the review step shows it. */
      cancellationPolicy: tour.cancellationPolicy.toSorted((a, b) => b.daysBefore - a.daysBefore),
      hasTerms: Boolean(tour.terms?.trim()),
    },
    // A booking made already opens, whatever the date's sale says now.
    closed: resume?.hold?.booked
      ? null
      : closedOf(settings.booksOnline, tour.pricingMode, departure.state, checkout !== null),
    rules: {
      infantsTakeSeats: settings.infantsTakeSeats,
      details: settings.travellerDetails,
      holdMinutes: settings.holdMinutes,
    },
    resume,
  };
};

export type CheckoutPage = NonNullable<Awaited<ReturnType<typeof checkoutPage>>>;
