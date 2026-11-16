import { compileFilter, escapeLike, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, eq, getTableColumns, gte, ilike, lte, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { changedFields, changedSummary, publishEvent } from '#/db/outbox.ts';
import { DEPARTURE_STATUSES, departures, itineraries, tours } from '#/db/schema/catalog.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { addDays, daysBetween } from '#/lib/days.ts';
import { reads, writes } from '#/orpc.ts';
import {
  conflict,
  Day,
  found,
  Id,
  listQuery,
  Page,
  pageOf,
  searchSql,
  sortedKeyset,
  Text,
  TimeOfDay,
} from '../shared.ts';
import { dropProperties } from '../properties/properties.ts';
import { moveAssignments } from '../resources/assignments.ts';
import { loadTour } from '../tours/tours.ts';
import { lockDeparture, seatCounts, seatsOf, withSeats } from './capacity.ts';
import { cutoffFor, movedCutoff } from './cutoff.ts';

const { orgId, ...columns } = getTableColumns(departures);

export const Departure = createSelectSchema(departures).omit({ orgId: true }).extend({
  confirmedSeats: z.int(),
  heldSeats: z.int(),
  availableSeats: z.int(),
  soldOut: z.boolean(),
});

const Schedule = z.object({
  startDate: Day,
  endDate: Day.optional(),
  departureTime: TimeOfDay.nullable().optional(),
  returnTime: TimeOfDay.nullable().optional(),
  minParticipants: z.int().min(1).max(10_000).optional(),
  bookingCutoff: z.coerce.date().nullable().optional(),
  notes: Text.optional(),
});

const checkParticipants = (minParticipants: number, capacity: number) => {
  if (minParticipants > capacity) {
    throw conflict(
      `The fewest participants (${minParticipants}) can't be more than the seats (${capacity})`,
      { minParticipants, capacity },
    );
  }
};

/** `TOUR-20260714`, then `TOUR-20260714-2` for a second departure that day. */
const nextCode = async (tx: Tx, prefix: string) => {
  const rows = await tx
    .select({ code: departures.code })
    .from(departures)
    .where(ilike(departures.code, `${escapeLike(prefix)}%`));

  const taken = new Set(rows.map((row) => row.code.toLowerCase()));
  let suffix = 1;
  const codeOf = (n: number) => (n === 1 ? prefix : `${prefix}-${n}`);

  while (taken.has(codeOf(suffix).toLowerCase())) suffix += 1;

  return codeOf(suffix).toUpperCase();
};

/** The latest published itinerary of the tour, or the given one if it is the tour's and published. */
export const itineraryFor = async (tx: Tx, tourId: string, itineraryId?: string | null) => {
  const [itinerary] = await tx
    .select({ id: itineraries.id })
    .from(itineraries)
    .where(
      and(
        eq(itineraries.tourId, tourId),
        eq(itineraries.status, 'published'),
        itineraryId ? eq(itineraries.id, itineraryId) : undefined,
      ),
    )
    .orderBy(sql`${itineraries.version} desc`)
    .limit(1);

  if (itineraryId && !itinerary) throw conflict('Pick a published itinerary of this tour');

  return itinerary?.id ?? null;
};

export const loadDeparture = async (tx: Tx, id: string) => {
  const departure = found(
    (await tx.select(columns).from(departures).where(eq(departures.id, id)))[0],
    'No such departure',
  );

  return withSeats(departure, await seatsOf(tx, id));
};

const tourName = sql<string>`(select ${tours.name} from ${tours} where ${tours.id} = ${departures.tourId})`;

export const DEPARTURE_FILTER = {
  'subject.code': { type: 'text', expr: departures.code },
  'subject.tourName': { type: 'text', expr: tourName },
  'subject.status': { type: 'select', expr: departures.status },
  'subject.startDate': { type: 'date', expr: departures.startDate, dateOnly: true },
  'subject.endDate': { type: 'date', expr: departures.endDate, dateOnly: true },
  'subject.capacity': { type: 'number', expr: departures.capacity },
  'subject.ready': { type: 'boolean', expr: sql`(${departures.readyAt} is not null)` },
  'subject.createdBy': { type: 'member', expr: departures.createdBy },
} satisfies FilterFields;

export const DEPARTURE_SORTABLE = ['name', 'startDate', 'endDate'] as const;

const DEPARTURE_SORTS = {
  name: departures.code,
  startDate: departures.startDate,
  endDate: departures.endDate,
} satisfies Record<(typeof DEPARTURE_SORTABLE)[number], AnyColumn>;

const list = reads(PERMISSIONS.view)
  .input(
    Page.extend({
      ...listQuery(DEPARTURE_SORTABLE),
      tourId: Id.optional(),
      status: z.enum(DEPARTURE_STATUSES).optional(),
      from: Day.optional(),
      to: Day.optional(),
    }),
  )
  .output(z.object({ items: z.array(Departure), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      departures,
      departures.id,
      DEPARTURE_SORTS,
      input.sort,
      { keys: [sql`(${departures.endDate} < current_date)`, departures.startDate], order: 'asc' },
      input.cursor,
    );

    const rows = await tx
      .select(columns)
      .from(departures)
      .where(
        and(
          searchSql(input.search, departures.code, tourName),
          compileFilter(DEPARTURE_FILTER, input.filter, { me: member.userId }),
          input.tourId ? eq(departures.tourId, input.tourId) : undefined,
          input.status ? eq(departures.status, input.status) : undefined,
          input.from ? gte(departures.endDate, input.from) : undefined,
          input.to ? lte(departures.startDate, input.to) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    const seats = await seatCounts(
      tx,
      rows.map((row) => row.id),
    );

    return pageOf(
      rows.map((row) => withSeats(row, seats.get(row.id) ?? { confirmed: 0, held: 0 })),
      input.limit,
    );
  });

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Departure)
  .handler(async ({ input, context: { tx } }) => loadDeparture(tx, input.id));

const create = writes(PERMISSIONS.departureManage)
  .input(
    Schedule.extend({
      tourId: Id,
      itineraryId: Id.nullable().optional(),
      code: z.string().trim().min(1).max(60).optional(),
      capacity: z.int().min(1).max(100_000),
    }),
  )
  .output(Departure)
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.tourId);

    if (tour.status === 'archived') throw conflict('This tour is archived');

    const endDate = input.endDate ?? addDays(input.startDate, tour.durationDays - 1);

    if (endDate < input.startDate) throw conflict('A departure ends on or after its start');

    const [saved] = await tx
      .insert(departures)
      .values({
        ...input,
        bookingCutoff: await cutoffFor(tx, member.orgId, input),
        endDate,
        orgId: member.orgId,
        itineraryId: await itineraryFor(tx, tour.id, input.itineraryId),
        code:
          input.code ?? (await nextCode(tx, `${tour.code}-${input.startDate.replaceAll('-', '')}`)),
        createdBy: member.userId,
      })
      .returning(columns);

    const departure = found(saved, 'The departure was not saved');

    checkParticipants(departure.minParticipants, departure.capacity);
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.departure.created',
      entityType: 'departure',
      entityId: departure.id,
      payload: {
        departureId: departure.id,
        tourId: tour.id,
        startDate: departure.startDate,
        capacity: departure.capacity,
      },
      summary: `Scheduled ${tour.name} on ${departure.startDate}`,
      actorUserId: member.userId,
    });

    return withSeats(departure, { confirmed: 0, held: 0 });
  });

/** Reschedules or edits a departure that hasn't run. */
const update = writes(PERMISSIONS.departureManage)
  .input(Schedule.partial().extend({ id: Id, itineraryId: Id.nullable().optional() }))
  .output(Departure)
  .handler(async ({ input: { id, itineraryId, ...fields }, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, id);

    if (['in_progress', 'completed', 'cancelled'].includes(departure.status)) {
      throw conflict(`A ${departure.status.replace('_', ' ')} departure can't be changed`);
    }

    const startDate = fields.startDate ?? departure.startDate;

    // A new start keeps the departure's length unless a new end comes with it.
    const endDate =
      fields.endDate ?? addDays(startDate, daysBetween(departure.startDate, departure.endDate));

    if (endDate < startDate) throw conflict('A departure ends on or after its start');

    checkParticipants(fields.minParticipants ?? departure.minParticipants, departure.capacity);

    const shift = daysBetween(departure.startDate, startDate);
    const movedAssignments = shift ? await moveAssignments(tx, id, shift) : 0;

    await tx
      .update(departures)
      .set({
        ...fields,
        startDate,
        endDate,
        bookingCutoff: await movedCutoff(tx, departure, fields.bookingCutoff, shift),
        ...(itineraryId === undefined
          ? {}
          : { itineraryId: await itineraryFor(tx, departure.tourId, itineraryId) }),
      })
      .where(eq(departures.id, id));
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.departure.updated',
      entityType: 'departure',
      entityId: id,
      payload: {
        departureId: id,
        tourId: departure.tourId,
        from: { startDate: departure.startDate, endDate: departure.endDate },
        to: { startDate, endDate },
        rescheduled: startDate !== departure.startDate || endDate !== departure.endDate,
        movedAssignments,
      },
      summary:
        startDate === departure.startDate
          ? changedSummary(changedFields(departure, fields), departure.code)
          : `Moved ${departure.code} to ${startDate}`,
      actorUserId: member.userId,
    });

    return loadDeparture(tx, id);
  });

/** Never below the seats already taken. */
const setCapacity = writes(PERMISSIONS.departureManage)
  .input(z.object({ id: Id, capacity: z.int().min(1).max(100_000) }))
  .output(Departure)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.id);
    const seats = await seatsOf(tx, departure.id);

    if (input.capacity < seats.confirmed + seats.held) {
      throw conflict(`${seats.confirmed + seats.held} seats are already taken or held`, {
        taken: seats.confirmed + seats.held,
      });
    }

    checkParticipants(departure.minParticipants, input.capacity);

    await tx
      .update(departures)
      .set({ capacity: input.capacity })
      .where(eq(departures.id, departure.id));
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.departure.capacity_changed',
      entityType: 'departure',
      entityId: departure.id,
      payload: { departureId: departure.id, from: departure.capacity, to: input.capacity },
      summary: `Seats on ${departure.code}: ${departure.capacity} to ${input.capacity}`,
      actorUserId: member.userId,
    });

    return loadDeparture(tx, departure.id);
  });

/** Only a draft with no bookings or holds. */
const remove = writes(PERMISSIONS.departureManage)
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const departure = await lockDeparture(tx, input.id);

    const [booking] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.departureId, departure.id))
      .limit(1);

    const [hold] = await tx
      .select({ id: holds.id })
      .from(holds)
      .where(eq(holds.departureId, departure.id))
      .limit(1);

    if (departure.status !== 'draft' || booking || hold) {
      throw conflict(
        'Only a draft departure without bookings can be deleted; cancel this one instead',
      );
    }

    await tx.delete(departures).where(eq(departures.id, departure.id));
    await dropProperties(tx, 'departure', [departure.id]);

    return { id: departure.id };
  });

export const departureProcedures = { list, get, create, update, setCapacity, remove };
