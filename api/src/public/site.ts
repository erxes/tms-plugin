import { availableOn } from '#/modules/distribution/allocation.ts';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  CONTENT_LANGUAGES,
  PASSENGER_DETAILS,
  TOUR_MARKETS,
  tours,
  channels,
} from '#/db/schema/catalog.ts';
import { destinations } from '#/db/schema/places.ts';
import { settings } from '#/db/schema/settings.ts';
import type { Tx } from '#/db/client.ts';
import { dayIn } from '#/lib/days.ts';
import { canBookOnline } from '#/modules/distribution/portals.ts';
import { publishedList, publishedPictures, publishedText } from '#/modules/tours/revisions.ts';
import { sold } from './catalog.ts';
import { destinationImageUrl, imageUrl } from './images.ts';
import { offered } from './onSale.ts';
import { fetches } from './orpc.ts';
import { acceptsEnquiries } from './enquiries.ts';

// What a website reads besides its tours: the channel's settings that shape its pages, and the
// values its catalogue can be filtered by, with how many tours each has.

const site = fetches('catalog:read')
  .route({
    method: 'GET',
    path: '/site',
    summary:
      "The channel's name and the settings a website shows: time zone, today, and how it books online",
    tags: ['Site'],
  })
  .output(
    z.object({
      channelName: z.string(),
      timezone: z.string(),
      /** Today in the organisation's time zone: the first day departures may start. */
      today: z.string(),
      contentLanguage: z.enum(CONTENT_LANGUAGES),
      /** Whether visitors book online: the portal may read, make and confirm bookings. */
      booksOnline: z.boolean(),
      takesEnquiries: z.boolean(),
      /** Whether infants take a seat, so count against the seats left. */
      infantsTakeSeats: z.boolean(),
      /** The traveller details the company needs before a trip, to ask for when booking. */
      travellerDetails: z.array(z.enum(PASSENGER_DETAILS)),
      /** How long held seats stay held while the visitor books, in minutes. */
      holdMinutes: z.int(),
    }),
  )
  .handler(async ({ context: { tx, channelId, caller, member } }) => {
    const [channel] = await tx
      .select({ name: channels.name })
      .from(channels)
      .where(eq(channels.id, channelId));

    const [own] = await tx
      .select({
        timezone: settings.timezone,
        contentLanguage: settings.contentLanguage,
        infantsTakeSeats: settings.infantsTakeSeats,
        travellerDetails: settings.confirmNeedsDetails,
        holdMinutes: settings.holdMinutes,
      })
      .from(settings);

    const timezone = own?.timezone ?? 'UTC';

    return {
      channelName: channel?.name ?? '',
      timezone,
      today: dayIn(timezone),
      contentLanguage: own?.contentLanguage ?? 'mn',
      booksOnline: canBookOnline(caller.scopes),
      takesEnquiries: member.canChange() && acceptsEnquiries(caller),
      infantsTakeSeats: own?.infantsTakeSeats ?? true,
      travellerDetails: own?.travellerDetails ?? [],
      holdMinutes: own?.holdMinutes ?? 30,
    };
  });

const Facet = z.object({ value: z.string(), count: z.int() });

const Names = z.array(z.string());

const Pictures = z.array(z.object({ fileId: z.string(), role: z.string() }));

const counted = (values: string[]) =>
  [
    ...values.reduce(
      (tally, value) => tally.set(value, (tally.get(value) ?? 0) + 1),
      new Map<string, number>(),
    ),
  ]
    .map(([value, count]) => ({ value, count }))
    .toSorted((a, b) => b.count - a.count || a.value.localeCompare(b.value));

/** The organisation's own records of these destinations, by name in lower case. */
const listedPlaces = async (tx: Tx, channelId: string, names: string[]) => {
  const rows = names.length
    ? await tx
        .select({
          id: destinations.id,
          name: destinations.name,
          description: destinations.description,
          imageId: destinations.imageId,
        })
        .from(destinations)
        .where(
          and(
            availableOn(destinations.channelId, channelId),
            inArray(
              sql`lower(${destinations.name})`,
              names.map((name) => name.toLowerCase()),
            ),
          ),
        )
    : [];

  return new Map(rows.map((row) => [row.name.toLowerCase(), row]));
};

const facets = fetches('catalog:read')
  .route({
    method: 'GET',
    path: '/tours/facets',
    summary:
      'What the channel’s tours can be filtered by, each value with its number of tours; destinations with their own picture (else one from their newest tour) and description',
    tags: ['Tours'],
  })
  .output(
    z.object({
      total: z.int(),
      destinations: z.array(
        Facet.extend({
          picture: z.string().nullable(),
          /** The destination's own words; empty when it has none. */
          description: z.string(),
        }),
      ),
      categories: z.array(Facet),
      markets: z.array(Facet.extend({ value: z.enum(TOUR_MARKETS) })),
      /** Months (YYYY-MM) with a departure on sale, soonest first. */
      months: z.array(Facet),
      durationDays: z.object({ min: z.int(), max: z.int() }).nullable(),
    }),
  )
  .handler(async ({ context: { tx, member, channelId } }) => {
    const rows = await tx
      .select({
        id: tours.id,
        destinations: publishedList('destinations'),
        category: publishedText('category'),
        market: tours.market,
        durationDays: tours.durationDays,
        pictures: publishedPictures,
      })
      .from(tours)
      .where(sold(tx, channelId))
      .orderBy(desc(tours.createdAt), desc(tours.id));

    const read = rows.map((row) => ({
      ...row,
      destinations: Names.parse(row.destinations),
      pictures: Pictures.parse(row.pictures),
    }));

    const places = counted(read.flatMap((tour) => [...new Set(tour.destinations)]));

    const own = await listedPlaces(
      tx,
      channelId,
      places.map((place) => place.value),
    );

    const pictureOf = (destination: string) => {
      const listed = own.get(destination.toLowerCase());

      if (listed?.imageId) return destinationImageUrl(member.orgId, listed.id, listed.imageId);

      for (const tour of read) {
        const cover = tour.pictures.find((picture) => picture.role === 'cover') ?? tour.pictures[0];

        if (cover && tour.destinations.includes(destination)) {
          return imageUrl(member.orgId, tour.id, cover.fileId);
        }
      }

      return null;
    };

    const departures = await offered(tx, channelId, undefined, 10_000);
    const months = new Map<string, Set<string>>();

    for (const departure of departures) {
      const month = departure.startDate.slice(0, 7);

      months.set(month, (months.get(month) ?? new Set()).add(departure.tourId));
    }

    const days = read.map((tour) => tour.durationDays);

    return {
      total: read.length,
      destinations: places.map((facet) => ({
        ...facet,
        picture: pictureOf(facet.value),
        description: own.get(facet.value.toLowerCase())?.description ?? '',
      })),
      categories: counted(read.map((tour) => tour.category).filter(Boolean)),
      markets: counted(read.flatMap((tour) => (tour.market ? [tour.market] : []))).flatMap(
        (facet) => {
          const value = TOUR_MARKETS.find((market) => market === facet.value);

          return value ? [{ value, count: facet.count }] : [];
        },
      ),
      months: [...months]
        .map(([value, ids]) => ({ value, count: ids.size }))
        .toSorted((a, b) => a.value.localeCompare(b.value)),
      durationDays: days.length ? { min: Math.min(...days), max: Math.max(...days) } : null,
    };
  });

export const siteRoutes = { site, facets };
