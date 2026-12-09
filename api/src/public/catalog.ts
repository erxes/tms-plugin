import { ORPCError } from '@orpc/server';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { QueryBoolean } from '@erxes/core-contract';
import { departures, PRICING_MODES, tours } from '#/db/schema/catalog.ts';
import { assertOnSale } from '#/modules/departures/capacity.ts';
import { loadDeparture } from '#/modules/departures/departures.ts';
import { assertChannelSells, listedOn } from '#/modules/distribution/allocation.ts';
import { quote } from '#/modules/pricing/quote.ts';
import { PlannedDue, plannedToday } from '#/modules/bookings/schedule.ts';
import { PassengerMix } from '#/modules/pricing/rules.ts';
import { Day, Id, pageOf } from '#/modules/shared.ts';
import { fetches } from './orpc.ts';
import { PublicPrice } from './shown.ts';
import { LanguageQuery, published, tourColumns } from './localize.ts';
import { DEPARTURE_STATES, offered } from './onSale.ts';
import { FromPrice, priceFrom, rulesOf } from './sales.ts';

export const Paging = z.object({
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
  /** Sold out for this channel while it still sells: a signed-in traveller can join its waitlist. */
  waitlistOpen: z.boolean(),
  state: z.enum(DEPARTURE_STATES).meta({
    description:
      '`available` to book, `full`, or `closed`: its sales ended (only with `closed=true`)',
  }),
});

export const sold = (tx: Tx, channelId: string) =>
  and(eq(tours.status, 'published'), eq(tours.kind, 'product'), listedOn(tx, channelId));

export const offeredOne = async (tx: Tx, channelId: string, id: string) => {
  const [departure] = await offered(tx, channelId, eq(departures.id, id), 1);

  if (!departure) throw new ORPCError('NOT_FOUND', { message: 'No such departure' });

  return departure;
};

const listDepartures = fetches('catalog:read')
  .route({
    method: 'GET',
    path: '/departures',
    summary:
      'Departures on sale for this channel, soonest first, with the seats it can still sell and the price they start from',
    tags: ['Departures'],
  })
  .input(
    Paging.extend({
      tourId: Id.optional(),
      from: Day.optional(),
      to: Day.optional(),
      closed: QueryBoolean.optional().meta({
        description: 'Also the future departures whose sales closed, as `closed`',
      }),
    }).extend(LanguageQuery.shape),
  )
  .output(
    z.object({
      items: z.array(
        PublicDeparture.extend({
          /** The tour's name in the language asked. */
          tourName: z.string(),
          /** How the tour is priced: a group's price is for the whole group. */
          pricingMode: z.enum(PRICING_MODES),
          fromPrice: FromPrice.nullable(),
        }),
      ),
      nextCursor: z.string().nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const page = pageOf(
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
        { closed: input.closed ?? false },
      ),
      input.limit,
    );

    const tourIds = [...new Set(page.items.map((departure) => departure.tourId))];
    const rules = await rulesOf(tx, tourIds);

    const rows = tourIds.length
      ? await tx.select(tourColumns).from(tours).where(inArray(tours.id, tourIds))
      : [];

    const names = new Map(
      (await published(tx, member.orgId, rows, input.language)).map((read) => [
        read.tour.id,
        read.tour.name,
      ]),
    );

    return {
      ...page,
      items: page.items.map((departure) => ({
        ...departure,
        tourName: names.get(departure.tourId) ?? '',
        fromPrice:
          departure.state === 'closed'
            ? null
            : priceFrom(
                rules.filter((rule) => rule.tourId === departure.tourId),
                { ...departure, id: departure.tourId },
                channelId,
                { departureId: departure.id, startDate: departure.startDate },
              ),
      })),
    };
  });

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
    summary: 'What a group would pay on a departure now, and by when; nothing is kept',
    tags: ['Quotes'],
  })
  .input(z.object({ departureId: Id, passengers: PassengerMix }))
  .output(
    PublicPrice.extend({
      currency: z.string(),
      /** What would be due by when if booked today, from the channel's, tour's or company's terms. */
      schedule: z.array(PlannedDue),
    }),
  )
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

    const schedule = await plannedToday(
      tx,
      { tourId: departure.tourId, channelId },
      { total: price.total, passengers: input.passengers.length, startDate: departure.startDate },
    );

    return { ...price, currency, schedule };
  });

export const catalogRoutes = {
  departures: { list: listDepartures, get: getDeparture },
  availability,
  quotes: { create: createQuote },
};
