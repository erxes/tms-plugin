import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import {
  type CONTENT_LANGUAGES,
  type DEPARTURE_STATUSES,
  departures,
  itineraries,
  itineraryDays,
  type PRICING_MODES,
  type TOUR_MARKETS,
} from '#/db/schema/catalog.ts';
import { priceRules } from '#/db/schema/pricing.ts';
import { itineraryDayMedia, tourMedia } from '#/db/schema/content.ts';
import { conflict, type Reason, say } from '../shared.ts';
import { needsAlt } from './pictures.ts';

/** A picture's words, as the alt-text check reads them, from either picture table. */
const wordsOf = (table: typeof tourMedia | typeof itineraryDayMedia) => ({
  altMn: table.altMn,
  altEn: table.altEn,
  captionMn: table.captionMn,
  captionEn: table.captionEn,
  decorative: table.decorative,
});

/** What a tour needs before it is published, in the order the UI lists them. */
const PUBLISH_NEEDS = [
  'description',
  'market',
  'itinerary',
  'itineraryDays',
  'price',
  'pictureAlt',
] as const;

type Need = (typeof PUBLISH_NEEDS)[number];

export const PublishCheck = z.object({ need: z.enum(PUBLISH_NEEDS), met: z.boolean() });

type PublishCheck = z.infer<typeof PublishCheck>;

/** The tour fields the checks read; an edit is checked by passing the tour as it would be. */
interface Checked {
  id: string;
  contentLanguage: (typeof CONTENT_LANGUAGES)[number];
  description: string;
  durationDays: number;
  market: (typeof TOUR_MARKETS)[number] | null;
  pricingMode: (typeof PRICING_MODES)[number];
}

/** The tour's latest published itinerary version, if any. */
const latestPublished = async (tx: Tx, tourId: string) =>
  (
    await tx
      .select({ id: itineraries.id })
      .from(itineraries)
      .where(and(eq(itineraries.tourId, tourId), eq(itineraries.status, 'published')))
      .orderBy(desc(itineraries.version))
      .limit(1)
  )[0];

/**
 * Every picture the public would see has alt text in the tour's language, unless it is only
 * decoration: the tour's own pictures and those of its latest published itinerary's days.
 */
const picturesWorded = async (tx: Tx, tour: Checked) => {
  const itinerary = await latestPublished(tx, tour.id);

  const pictures = [
    ...(await tx.select(wordsOf(tourMedia)).from(tourMedia).where(eq(tourMedia.tourId, tour.id))),
    ...(itinerary
      ? await tx
          .select(wordsOf(itineraryDayMedia))
          .from(itineraryDayMedia)
          .where(eq(itineraryDayMedia.itineraryId, itinerary.id))
      : []),
  ];

  return !pictures.some((picture) => needsAlt(picture, tour.contentLanguage));
};

/** The day numbers of the tour's latest published itinerary, or null when none is published. */
const publishedDays = async (tx: Tx, tourId: string) => {
  const latest = await latestPublished(tx, tourId);

  if (!latest) return null;

  const days = await tx
    .select({ dayNumber: itineraryDays.dayNumber })
    .from(itineraryDays)
    .where(eq(itineraryDays.itineraryId, latest.id));

  return new Set(days.map((day) => day.dayNumber));
};

/** Its days are exactly 1 to the tour's length: none missing, none past the end. */
const covers = (numbers: ReadonlySet<number>, durationDays: number) =>
  numbers.size === durationDays &&
  Array.from({ length: durationDays }, (_, index) => index + 1).every((day) => numbers.has(day));

/**
 * The price it sells at: an active adult rule, which prices one adult per person and the whole
 * group per group. A tour priced on request has no price list, so it needs none.
 */
const hasPrice = async (tx: Tx, tour: Checked) => {
  if (tour.pricingMode === 'on_request') return true;

  const [price] = await tx
    .select({ id: priceRules.id })
    .from(priceRules)
    .where(
      and(
        eq(priceRules.tourId, tour.id),
        eq(priceRules.passengerType, 'adult'),
        eq(priceRules.active, true),
      ),
    )
    .limit(1);

  return price !== undefined;
};

export const publishChecks = async (tx: Tx, tour: Checked): Promise<PublishCheck[]> => {
  const days = await publishedDays(tx, tour.id);

  const met: Record<Need, boolean> = {
    description: tour.description.trim().length > 0,
    market: tour.market !== null,
    itinerary: days !== null,
    itineraryDays: days !== null && covers(days, tour.durationDays),
    price: await hasPrice(tx, tour),
    pictureAlt: await picturesWorded(tx, tour),
  };

  return PUBLISH_NEEDS.map((need) => ({ need, met: met[need] }));
};

const REASONS: Record<Need, (tour: Checked) => Reason> = {
  description: () => say('a description'),
  market: () => say('a market (inbound, outbound or domestic)'),
  itinerary: () => say('a published itinerary'),
  itineraryDays: (tour) =>
    say('a published itinerary for days 1 to {{days}}', { days: tour.durationDays }),
  price: (tour) => say(tour.pricingMode === 'per_group' ? 'a group price' : 'an adult price'),
  pictureAlt: () => say('alt text on every picture that is not decoration'),
};

/** The needs not met; the itinerary's days aren't named while it has no itinerary at all. */
const unmet = (checks: PublishCheck[]) => {
  const missing = checks.filter((check) => !check.met);
  const noItinerary = missing.some((check) => check.need === 'itinerary');

  return missing.filter((check) => !(noItinerary && check.need === 'itineraryDays'));
};

/** Refuses publishing a tour that lacks something it needs, naming each. */
export const assertPublishable = async (tx: Tx, tour: Checked) => {
  const missing = unmet(await publishChecks(tx, tour)).map((check) => REASONS[check.need](tour));

  if (missing.length) throw conflict('To publish, the tour needs {{missing}}', { missing });
};

/** The needs a tour meets now, to compare with after a change. */
export const metNeeds = async (tx: Tx, tour: Checked) =>
  new Set((await publishChecks(tx, tour)).filter((check) => check.met).map((check) => check.need));

/**
 * A published tour keeps what publishing needs: refuses a change that loses a need it `had`. One
 * it already lacked (it was published before the check existed) doesn't block other changes.
 */
export const assertKept = async (tx: Tx, had: ReadonlySet<Need>, after: Checked) => {
  const lost = unmet(await publishChecks(tx, after))
    .filter((check) => had.has(check.need))
    .map((check) => REASONS[check.need](after));

  if (lost.length) throw conflict('A published tour must keep {{missing}}', { missing: lost });
};

/** An edit to the tour's own fields, checked against the tour as it is. */
export const assertStillPublishable = async (tx: Tx, before: Checked, after: Checked) =>
  assertKept(tx, await metNeeds(tx, before), after);

/** Departures still to run or running: archiving waits for every one of them. */
const LIVE_DEPARTURES = ['draft', 'open', 'closed', 'in_progress'] as const;

/** Departures sold or running: unpublishing waits for these. A draft isn't on sale yet. */
const ACTIVE_DEPARTURES = ['open', 'closed', 'in_progress'] as const;

type DepartureStatus = (typeof DEPARTURE_STATUSES)[number];

const departuresIn = (tx: Tx, tourId: string, statuses: readonly DepartureStatus[]) =>
  tx
    .select({ code: departures.code })
    .from(departures)
    .where(and(eq(departures.tourId, tourId), inArray(departures.status, statuses)))
    .orderBy(departures.startDate);

const refuseWith = (reason: string, rows: { code: string }[]) => {
  if (rows.length) {
    throw conflict(
      reason,
      { codes: rows.map((row) => row.code).join(', ') },
      { departureCodes: rows.map((row) => row.code) },
    );
  }
};

/** Refuses archiving a tour whose departures haven't finished or been cancelled. */
export const assertArchivable = async (tx: Tx, tourId: string) =>
  refuseWith(
    'Complete or cancel its departures before archiving the tour: {{codes}}',
    await departuresIn(tx, tourId, LIVE_DEPARTURES),
  );

/** Refuses unpublishing a tour with departures open for sale, closed or running. */
export const assertUnpublishable = async (tx: Tx, tourId: string) =>
  refuseWith(
    'Complete or cancel its active departures before unpublishing the tour: {{codes}}',
    await departuresIn(tx, tourId, ACTIVE_DEPARTURES),
  );
