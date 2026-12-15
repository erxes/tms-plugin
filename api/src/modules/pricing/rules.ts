import { asc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { ROOM_PREFERENCES } from '#/db/schema/bookings.ts';
import { PriceSnapshot } from '#/db/schema/price.ts';
import { departures, PASSENGER_TYPES } from '#/db/schema/catalog.ts';
import { priceRules } from '#/db/schema/pricing.ts';
import { reads, writes } from '#/orpc.ts';
import { loadChannel } from '../distribution/allocation.ts';
import { conflict, Day, found, Id, Money, Percent, Short } from '../shared.ts';
import { assertKept, metNeeds } from '../tours/publishing.ts';
import { loadTour, type TourRow } from '../tours/tours.ts';
import { quote } from './quote.ts';

const { orgId, ...columns } = getTableColumns(priceRules);

const PriceRule = createSelectSchema(priceRules).omit({ orgId: true });

const Fields = z.object({
  departureId: Id.nullable().optional(),
  channelId: Id.nullable().optional(),
  passengerType: z.enum(PASSENGER_TYPES),
  amount: Money,
  singleSupplement: Money.optional(),
  minPassengers: z.int().min(1).max(10_000).optional(),
  validFrom: Day.nullable().optional(),
  validUntil: Day.nullable().optional(),
  active: z.boolean().optional(),
  label: Short.optional(),
});

export const PassengerMix = z
  .array(
    z.object({
      passengerType: z.enum(PASSENGER_TYPES).default('adult'),
      roomType: z.enum(ROOM_PREFERENCES).default('twin'),
    }),
  )
  .min(1)
  .max(500);

/** A departure-level rule must be for one of the tour's departures. */
const checkDeparture = async (tx: Tx, tourId: string, departureId: string | null | undefined) => {
  if (!departureId) return;

  const [departure] = await tx
    .select({ tourId: departures.tourId })
    .from(departures)
    .where(eq(departures.id, departureId));

  if (departure?.tourId !== tourId) throw conflict('That departure is not of this tour');
};

/**
 * A rule must fit the tour's pricing mode: a tour priced on request has no price list, and a
 * per-group tour's rule prices the whole group, so it is stored as an adult rule.
 */
const checkMode = (tour: TourRow, passengerType: string | undefined) => {
  if (tour.pricingMode === 'on_request') {
    throw conflict('This tour is priced on request: it has no price list');
  }

  if (
    tour.pricingMode === 'per_group' &&
    passengerType !== undefined &&
    passengerType !== 'adult'
  ) {
    throw conflict(
      'A per-group tour has one price for the whole group, not one per passenger type',
    );
  }
};

/**
 * Changes a published tour's prices, refusing the change when the tour would lose the price it
 * sells at. Writes run first, in the same transaction, so the check sees the prices after them.
 */
const keepingPrice = async <T>(tx: Tx, tour: TourRow, write: () => Promise<T>) => {
  if (tour.status !== 'published') return write();

  const had = await metNeeds(tx, tour);
  const result = await write();

  await assertKept(tx, had, tour);

  return result;
};

const checkPeriod = (rule: { validFrom?: string | null; validUntil?: string | null }) => {
  if (rule.validFrom && rule.validUntil && rule.validUntil < rule.validFrom) {
    throw conflict('A price ends on or after it starts');
  }
};

/** A rule with the code and start of its departure when it is departure-level. */
const ListedRule = PriceRule.extend({
  departureCode: z.string().nullable(),
  departureStartDate: z.string().nullable(),
});

const listed = (tx: Tx) =>
  tx
    .select({
      ...columns,
      departureCode: departures.code,
      departureStartDate: departures.startDate,
    })
    .from(priceRules)
    .leftJoin(departures, eq(departures.id, priceRules.departureId));

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "List a tour's price rules by passenger type, each with its departure's code and start date when it has one",
  })
  .input(z.object({ tourId: Id }))
  .output(z.array(ListedRule))
  .handler(async ({ input, context: { tx } }) =>
    listed(tx)
      .where(eq(priceRules.tourId, input.tourId))
      .orderBy(
        asc(priceRules.passengerType),
        asc(priceRules.minPassengers),
        asc(priceRules.createdAt),
      ),
  );

const get = reads(PERMISSIONS.view)
  .route({ summary: "One price rule, with its departure's code and start date when it has one" })
  .input(z.object({ id: Id }))
  .output(ListedRule)
  .handler(async ({ input, context: { tx } }) =>
    found((await listed(tx).where(eq(priceRules.id, input.id)))[0], 'No such price'),
  );

const create = writes(PERMISSIONS.priceManage)
  .route({
    summary:
      'Add a price rule to a tour, departure or channel, in minor units, valid between optional YYYY-MM-DD dates',
  })
  .input(Fields.extend({ tourId: Id }))
  .output(PriceRule)
  .handler(async ({ input, context: { tx, member } }) => {
    checkMode(await loadTour(tx, input.tourId), input.passengerType);
    await checkDeparture(tx, input.tourId, input.departureId);
    checkPeriod(input);

    if (input.channelId) await loadChannel(tx, input.channelId);

    const [rule] = await tx
      .insert(priceRules)
      .values({ ...input, orgId: member.orgId })
      .returning(columns);

    return found(rule, 'The price was not saved');
  });

const update = writes(PERMISSIONS.priceManage)
  .route({ summary: 'Change a price rule; amounts in minor units, dates YYYY-MM-DD' })
  .input(Fields.partial().extend({ id: Id }))
  .output(PriceRule)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const current = found(
      (await tx.select(columns).from(priceRules).where(eq(priceRules.id, id)))[0],
      'No such price',
    );

    const tour = await loadTour(tx, current.tourId);

    checkMode(tour, fields.passengerType);
    await checkDeparture(tx, current.tourId, fields.departureId);
    checkPeriod({ ...current, ...fields });

    if (fields.channelId) await loadChannel(tx, fields.channelId);

    const [rule] = await keepingPrice(tx, tour, () =>
      tx.update(priceRules).set(fields).where(eq(priceRules.id, id)).returning(columns),
    );

    return found(rule, 'No such price');
  });

const remove = writes(PERMISSIONS.priceManage)
  .route({ summary: 'Delete a price rule' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const current = found(
      (await tx.select(columns).from(priceRules).where(eq(priceRules.id, input.id)))[0],
      'No such price',
    );

    const [removed] = await keepingPrice(tx, await loadTour(tx, current.tourId), () =>
      tx.delete(priceRules).where(eq(priceRules.id, input.id)).returning({ id: priceRules.id }),
    );

    return found(removed, 'No such price');
  });

/** What a group would pay on a departure now. Nothing is kept. */
const quoteProcedure = reads(PERMISSIONS.view)
  .route({
    summary:
      'Price a group of passengers on a departure now, with discount in minor units and commission percent; saves nothing',
  })
  .input(
    z.object({
      departureId: Id,
      channelId: Id.nullable().default(null),
      passengers: PassengerMix,
      discount: Money.default(0),
      commissionPercent: Percent.default(0),
    }),
  )
  .output(PriceSnapshot)
  .handler(async ({ input, context: { tx } }) => {
    const departure = found(
      (await tx.select().from(departures).where(eq(departures.id, input.departureId)))[0],
      'No such departure',
    );

    return quote(tx, departure.tourId, { ...input, startDate: departure.startDate });
  });

export const priceProcedures = { list, get, create, update, remove, quote: quoteProcedure };
