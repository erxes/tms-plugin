import { ORPCError } from '@orpc/client';
import { z } from 'zod';
import { logger } from '../server/logger.ts';
import type { SiteRequest } from './context.ts';
import { datesOf, monthOf, moneyOf } from './format.ts';
import type { Language } from './languages.ts';

// What the pages show of the catalogue, read from TMS and made ready to render: dates and money
// written out in the page's language here, on the server, so the browser shows the same words.

type Tms = SiteRequest['tms'];

type Listed = Awaited<ReturnType<Tms['tours']['list']>>['items'][number];

type Departure = Awaited<ReturnType<Tms['departures']['list']>>['items'][number];

/** A price as TMS gives it: from an amount, for each person or the whole group, or on request. */
export type PriceView =
  | { kind: 'amount'; amount: string; per: 'person' | 'group' }
  | { kind: 'request' }
  | { kind: 'none' };

export interface TourCard {
  id: string;
  name: string;
  summary: string;
  destinations: string[];
  category: string;
  durationDays: number;
  market: Listed['market'];
  picture: string | null;
  price: PriceView;
  next: { id: string; dates: string; seats: number; soldOut: boolean } | null;
  /** How the tour runs: `scheduled` with dates, or `on_request`. */
  scheduling: Listed['scheduling'];
}

export interface DepartureView {
  id: string;
  tourId: string;
  tourName: string;
  dates: string;
  startDate: string;
  seats: number;
  state: Departure['state'];
  price: PriceView;
}

const priceView = (
  price: Listed['fromPrice'],
  pricingMode: Listed['pricingMode'],
  language: Language,
): PriceView => {
  if (pricingMode === 'on_request') return { kind: 'request' };

  if (!price) return { kind: 'none' };

  return {
    kind: 'amount',
    amount: moneyOf(price.amount, price.currency, language),
    per: price.per,
  };
};

export const cardOf = (tour: Listed, language: Language): TourCard => ({
  id: tour.id,
  name: tour.name,
  summary: tour.summary,
  destinations: tour.destinations,
  category: tour.category,
  durationDays: tour.durationDays,
  market: tour.market,
  picture: tour.images[0] ?? null,
  price: priceView(tour.fromPrice, tour.pricingMode, language),
  next: tour.nextDeparture
    ? {
        id: tour.nextDeparture.id,
        dates: datesOf(tour.nextDeparture.startDate, tour.nextDeparture.endDate, language),
        seats: tour.nextDeparture.availableSeats,
        soldOut: tour.nextDeparture.soldOut,
      }
    : null,
  scheduling: tour.scheduling,
});

export const departureOf = (departure: Departure, language: Language): DepartureView => ({
  id: departure.id,
  tourId: departure.tourId,
  tourName: departure.tourName,
  dates: datesOf(departure.startDate, departure.endDate, language),
  startDate: departure.startDate,
  seats: departure.availableSeats,
  state: departure.state,
  price:
    departure.state === 'closed'
      ? { kind: 'none' }
      : priceView(departure.fromPrice, departure.pricingMode, language),
});

/** TMS's answer, or null after logging why there is none, so the page says so and still renders. */
export const attempt = async <T>(
  { site }: SiteRequest,
  what: string,
  call: () => Promise<T>,
): Promise<T | null> => {
  try {
    return await call();
  } catch (error) {
    logger.error({ err: error, site: site.id }, `TMS did not answer: ${what}`);

    return null;
  }
};

/** The tour, null when TMS doesn't sell it on this site (404), undefined when TMS failed. */
export const tourOf = async (visit: SiteRequest, id: string, language: Language) => {
  try {
    return await visit.tms.tours.get({ id, language });
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') return null;

    logger.error({ err: error, site: visit.site.id }, 'TMS did not answer: a tour');

    return undefined;
  }
};

const Words = z.string().trim().min(1).max(200);

/** One value from the address, when it can be one; anything else is left out. */
const pick = <T>(schema: z.ZodType<T>, value: string | null) => {
  if (value === null) return undefined;

  const parsed = schema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
};

/** The filters a visitor chose, from the address. */
export const filtersOf = (search: URLSearchParams) => ({
  search: pick(Words, search.get('search')),
  destination: pick(Words, search.get('destination')),
  category: pick(Words, search.get('category')),
  market: pick(z.enum(['inbound', 'outbound', 'domestic']), search.get('market')),
  month: pick(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), search.get('month')),
  length: pick(z.enum(['short', 'medium', 'long']), search.get('length')),
  available: pick(z.literal('true'), search.get('available')),
  cursor: pick(z.string().max(80), search.get('cursor')),
});

export type Filters = ReturnType<typeof filtersOf>;

/** Trip lengths a visitor picks from, as day ranges. */
export const LENGTHS = {
  short: { maxDays: 3 },
  medium: { minDays: 4, maxDays: 7 },
  long: { minDays: 8 },
} as const;

export const monthLabels = (months: { value: string; count: number }[], language: Language) =>
  months.map((month) => ({ ...month, label: monthOf(month.value, language) }));

type Detail = Awaited<ReturnType<Tms['tours']['get']>>;

/** A tour's page: its card, its published words and pictures, its days and its terms. */
/**
 * What a booking pays up front under the tour's terms on this site (the channel's, else the
 * tour's, else the company's), and how long before the start the rest is due; null: no deposit.
 */
const depositOf = ({ paymentTerms: terms, currency }: Detail, language: Language) => {
  if (terms.deposit <= 0) return null;

  return {
    percent: terms.depositKind === 'percent' ? terms.deposit : null,
    perTraveller:
      terms.depositKind === 'per_passenger' ? moneyOf(terms.deposit, currency, language) : null,
    balanceDaysBefore: terms.balanceDaysBefore,
  };
};

export const detailOf = (tour: Detail, language: Language) => ({
  ...cardOf(tour, language),
  description: tour.description,
  highlights: tour.highlights,
  included: tour.included,
  excluded: tour.excluded,
  importantInfo: tour.importantInfo,
  terms: tour.terms,
  difficulty: tour.difficulty,
  minGroupSize: tour.minGroupSize,
  maxGroupSize: tour.maxGroupSize,
  cancellationPolicy: tour.cancellationPolicy,
  seoTitle: tour.seoTitle,
  seoDescription: tour.seoDescription,
  /** Every word is in the page's language: none fell back to the tour's own. */
  translated: tour.fallback.length === 0 || tour.language === tour.contentLanguage,
  photos: tour.pictures,
  itinerary: tour.itinerary,
  itineraryCover: tour.itineraryCoverUrl,
  dayPictures: tour.dayPictures,
  deposit: depositOf(tour, language),
});

export type TourDetail = ReturnType<typeof detailOf>;
