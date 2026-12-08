import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  ilike,
  isNull,
  lte,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { dayIn } from '#/lib/days.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { listings } from '#/db/schema/distribution.ts';
import { onSaleAddons, PublicAddon } from '#/modules/addons/model.ts';
import { assertOnSale, seatCounts } from '#/modules/departures/capacity.ts';
import { loadDeparture } from '#/modules/departures/departures.ts';
import { allocationOf, assertChannelSells, listedOn } from '#/modules/distribution/allocation.ts';
import { quote } from '#/modules/pricing/quote.ts';
import { PriceSnapshot } from '#/db/schema/bookings.ts';
import { PassengerMix } from '#/modules/pricing/rules.ts';
import { timezoneOf } from '#/modules/settings/settings.ts';
import { Day, Id, Language, pageOf, Short } from '#/modules/shared.ts';
import { daysOf, ItineraryDay, publishedItinerary } from '#/modules/tours/itineraries.ts';
import { Tour } from '#/modules/tours/tours.ts';
import { daysIn, toursIn } from '#/modules/translations/rows.ts';
import { imageUrl, photosOf, withImages } from './images.ts';
import { fetches, readsCore } from './orpc.ts';

const { orgId, createdBy, ...tourColumns } = getTableColumns(tours);

/** `images`: the tour's photos, the main one first, as addresses an `<img src>` opens with no key. */
const PublicTour = Tour.omit({ createdBy: true, productId: true }).extend({
  images: z.array(z.string()),
});

const PublicDay = ItineraryDay.omit({ supplierId: true, notes: true, imageIds: true }).extend({
  images: z.array(z.string()),
});

/** A language the organisation translates into: its translated fields over the default text. */
const InLanguage = z.object({ language: Language.optional() });

const Paging = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const PublicDeparture = z.object({
  id: z.string(),
  tourId: z.string(),
  code: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  departureTime: z.string().nullable(),
  returnTime: z.string().nullable(),
  bookingCutoff: z.date().nullable(),
  currency: z.string(),
  availableSeats: z.int(),
  soldOut: z.boolean(),
  /** Sold out for this channel: a signed-in traveller can join its waitlist. */
  waitlistOpen: z.boolean(),
});

const none = { confirmed: 0, held: 0 };

const sold = (tx: Tx, channelId: string) =>
  and(eq(tours.status, 'published'), listedOn(tx, channelId));

const offered = async (tx: Tx, channelId: string, filter: SQL | undefined, limit: number) => {
  const today = dayIn(await timezoneOf(tx));

  const listing = tx
    .select({
      published: listings.published,
      allocation: listings.allocation,
      cutoffDays: listings.cutoffDays,
    })
    .from(listings)
    .where(
      and(
        eq(listings.channelId, channelId),
        eq(listings.tourId, departures.tourId),
        or(isNull(listings.departureId), eq(listings.departureId, departures.id)),
      ),
    )
    .orderBy(sql`${listings.departureId} is null`)
    .limit(1)
    .as('listing');

  const rows = await tx
    .select({
      id: departures.id,
      tourId: departures.tourId,
      code: departures.code,
      startDate: departures.startDate,
      endDate: departures.endDate,
      departureTime: departures.departureTime,
      returnTime: departures.returnTime,
      bookingCutoff: departures.bookingCutoff,
      capacity: departures.capacity,
      currency: tours.currency,
      allocation: listing.allocation,
    })
    .from(departures)
    .innerJoin(tours, eq(tours.id, departures.tourId))
    .innerJoinLateral(listing, sql`true`)
    .where(
      and(
        eq(departures.status, 'open'),
        eq(tours.status, 'published'),
        eq(listing.published, true),
        or(isNull(departures.bookingCutoff), gt(departures.bookingCutoff, sql`now()`)),
        or(
          isNull(listing.cutoffDays),
          sql`${departures.startDate} - ${today}::date - 1 >= ${listing.cutoffDays}`,
        ),
        filter,
      ),
    )
    .orderBy(asc(departures.startDate), asc(departures.id))
    .limit(limit);

  const ids = rows.map((row) => row.id);
  const all = await seatCounts(tx, ids);
  const own = await seatCounts(tx, ids, {}, channelId);

  return rows.map(({ capacity, allocation, ...row }) => {
    const taken = all.get(row.id) ?? none;
    const free = Math.max(capacity - taken.confirmed - taken.held, 0);
    const left = allocationOf({ allocation }, own.get(row.id) ?? none);
    const availableSeats = left === null ? free : Math.min(free, left);

    return {
      ...row,
      availableSeats,
      soldOut: availableSeats === 0,
      waitlistOpen: availableSeats === 0,
    };
  });
};

export const offeredOne = async (tx: Tx, channelId: string, id: string) => {
  const [departure] = await offered(tx, channelId, eq(departures.id, id), 1);

  if (!departure) throw new ORPCError('NOT_FOUND', { message: 'No such departure' });

  return departure;
};

const listTours = readsCore('catalog:read')
  .route({
    method: 'GET',
    path: '/tours',
    summary: 'The tours this channel sells, in one of its languages if asked',
    tags: ['Tours'],
  })
  .input(Paging.extend({ search: Short.optional(), ...InLanguage.shape }))
  .output(z.object({ items: z.array(PublicTour), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { member, channelId } }) => {
    const pattern = input.search ? `%${escapeLike(input.search)}%` : undefined;

    const rows = await withOrg(member.orgId, async (tx) => {
      const found = await tx
        .select(tourColumns)
        .from(tours)
        .where(
          and(
            sold(tx, channelId),
            pattern ? or(ilike(tours.name, pattern), ilike(tours.destination, pattern)) : undefined,
            input.cursor
              ? sql`(${tours.createdAt}, ${tours.id}) < (select created_at, id from ${tours} where id = ${input.cursor})`
              : undefined,
          ),
        )
        .orderBy(desc(tours.createdAt), desc(tours.id))
        .limit(input.limit + 1);

      return toursIn(tx, input.language, found);
    });

    const page = pageOf(rows, input.limit);
    const photos = await photosOf(member.orgId, page.items);

    return { ...page, items: page.items.map(withImages(member.orgId, photos)) };
  });

const getTour = readsCore('catalog:read')
  .route({
    method: 'GET',
    path: '/tours/{id}',
    summary:
      'A tour with its day-by-day itinerary and the add-ons on sale with it, in one of its languages if asked',
    tags: ['Tours'],
  })
  .input(z.object({ id: Id, ...InLanguage.shape }))
  .output(
    PublicTour.extend({
      itineraryCoverUrl: z.string().nullable(),
      itinerary: z.array(PublicDay),
      addons: z.array(PublicAddon),
    }),
  )
  .handler(async ({ input, context: { member, channelId } }) => {
    const tour = await withOrg(member.orgId, async (tx) => {
      const [found] = await tx
        .select(tourColumns)
        .from(tours)
        .where(and(eq(tours.id, input.id), sold(tx, channelId)));

      if (!found) throw new ORPCError('NOT_FOUND', { message: 'No such tour' });

      const version = await publishedItinerary(tx, found.id);
      const days = await daysIn(tx, input.language, version ? await daysOf(tx, version.id) : []);
      const url = (id: string) => imageUrl(member.orgId, found.id, id);
      const [translated = found] = await toursIn(tx, input.language, [found]);

      return {
        ...translated,
        itineraryCoverUrl: version?.coverImageId ? url(version.coverImageId) : null,
        itinerary: days.map(({ imageIds, ...day }) => ({ ...day, images: imageIds.map(url) })),
        addons: await onSaleAddons(tx, found.id),
      };
    });

    return withImages(member.orgId, await photosOf(member.orgId, [tour]))(tour);
  });

const listDepartures = fetches('catalog:read')
  .route({
    method: 'GET',
    path: '/departures',
    summary: 'Departures on sale for this channel, soonest first, with the seats it can still sell',
    tags: ['Departures'],
  })
  .input(Paging.extend({ tourId: Id.optional(), from: Day.optional(), to: Day.optional() }))
  .output(z.object({ items: z.array(PublicDeparture), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, channelId } }) =>
    pageOf(
      await offered(
        tx,
        channelId,
        and(
          input.tourId ? eq(departures.tourId, input.tourId) : undefined,
          input.from ? gte(departures.startDate, input.from) : undefined,
          input.to ? lte(departures.startDate, input.to) : undefined,
          input.cursor
            ? sql`(${departures.startDate}, ${departures.id}) > (select start_date, id from ${departures} where id = ${input.cursor})`
            : undefined,
        ),
        input.limit + 1,
      ),
      input.limit,
    ),
  );

const getDeparture = fetches('catalog:read')
  .route({
    method: 'GET',
    path: '/departures/{id}',
    summary: 'One departure on sale for this channel',
    tags: ['Departures'],
  })
  .input(z.object({ id: Id }))
  .output(PublicDeparture)
  .handler(async ({ input, context: { tx, channelId } }) => offeredOne(tx, channelId, input.id));

const availability = fetches('catalog:read')
  .route({
    method: 'GET',
    path: '/availability',
    summary: 'Whether a departure still has the seats asked for',
    tags: ['Departures'],
  })
  .input(z.object({ departureId: Id, seats: z.coerce.number().int().min(1).max(1000).default(1) }))
  .output(
    z.object({
      departureId: z.string(),
      seats: z.int(),
      availableSeats: z.int(),
      available: z.boolean(),
      /** The seats are not there: a signed-in traveller can wait for them. */
      waitlistOpen: z.boolean(),
    }),
  )
  .handler(async ({ input, context: { tx, channelId } }) => {
    const departure = await offeredOne(tx, channelId, input.departureId);

    return {
      departureId: departure.id,
      seats: input.seats,
      availableSeats: departure.availableSeats,
      available: input.seats <= departure.availableSeats,
      waitlistOpen: input.seats > departure.availableSeats,
    };
  });

const createQuote = fetches('catalog:read')
  .route({
    method: 'POST',
    path: '/quotes',
    summary: 'What a group would pay on a departure now; nothing is kept',
    tags: ['Quotes'],
  })
  .input(z.object({ departureId: Id, passengers: PassengerMix }))
  .output(PriceSnapshot.extend({ currency: z.string() }))
  .handler(async ({ input, context: { tx, channelId } }) => {
    const { currency } = await offeredOne(tx, channelId, input.departureId);
    const departure = await loadDeparture(tx, input.departureId);

    assertOnSale(departure);

    const sale = await assertChannelSells(tx, channelId, departure, 0);

    const price = await quote(tx, departure.tourId, {
      departureId: departure.id,
      channelId,
      startDate: departure.startDate,
      passengers: input.passengers,
      discount: 0,
      commissionPercent: sale.commissionPercent,
    });

    return { ...price, currency };
  });

export const catalogRoutes = {
  tours: { list: listTours, get: getTour },
  departures: { list: listDepartures, get: getDeparture },
  availability,
  quotes: { create: createQuote },
};
