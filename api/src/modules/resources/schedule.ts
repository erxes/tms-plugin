import { and, asc, count, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import {
  AVAILABILITY_KINDS,
  AVAILABILITY_STATUSES,
  OPEN_AVAILABILITY,
  resourceUnavailability as unavailable,
} from '#/db/schema/availability.ts';
import { bookings, passengers, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { assignments, resources, RESOURCE_TYPES } from '#/db/schema/operations.ts';
import { addDays, dayIn, startOfDay } from '#/lib/days.ts';
import { reads } from '#/orpc.ts';
import { timezoneOf } from '../settings/settings.ts';
import { Day, found, Id, keyset, Page, pageOf, searchSql, Short } from '../shared.ts';
import {
  activeAssignmentsIn,
  assignmentWindow,
  localInstant,
  LocalTime,
  localWindow,
} from './assignment-window.ts';

import { unavailabilityIn, unavailabilityQuery } from './availability-conflicts.ts';

const resource = { id: resources.id, name: resources.name, type: resources.type };
const ResourceRow = z.object({ id: Id, name: z.string(), type: z.enum(RESOURCE_TYPES) });
const Cursor = z.string().nullable();

const resourcePage = (cursor: string | undefined) =>
  keyset(resources, resources.id, [resources.type, resources.name], 'asc', cursor);

const datesOf = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({ startDate: departures.startDate, endDate: departures.endDate })
    .from(departures)
    .where(eq(departures.id, id));

  return found(row, 'No such departure');
};

export const departureSummary = reads(PERMISSIONS.view)
  .route({
    summary:
      'Get the organisation time zone and a confirmed passenger count for assignment planning',
  })
  .input(z.object({ departureId: Id }))
  .output(z.object({ timezone: z.string(), confirmedPassengers: z.int() }))
  .handler(async ({ input: { departureId }, context: { tx } }) => {
    await datesOf(tx, departureId);

    const timezone = await timezoneOf(tx);

    const [row] = await tx
      .select({ total: count(passengers.id) })
      .from(passengers)
      .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
      .where(and(eq(bookings.departureId, departureId), inArray(bookings.status, SEAT_TAKING)));

    return { timezone, confirmedPassengers: row?.total ?? 0 };
  });

export const candidates = reads(PERMISSIONS.view)
  .route({
    summary: 'Find active resources and the first assignment conflict for a departure window',
  })
  .input(
    Page.extend({
      departureId: Id,
      startsLocal: LocalTime.optional(),
      endsLocal: LocalTime.optional(),
      type: z.enum(RESOURCE_TYPES).optional(),
      minimumSeats: z.int().min(1).max(1000).optional(),
      language: Short.optional(),
      search: Short.optional(),
    }),
  )
  .output(
    z.object({
      startsAt: z.date(),
      endsAt: z.date(),
      startsLocal: LocalTime,
      endsLocal: LocalTime,
      items: z.array(
        ResourceRow.extend({
          capacity: z.int().nullable(),
          languages: z.array(z.string()),
          conflictDepartureId: Id.nullable(),
          conflictDepartureCode: z.string().nullable(),
          unavailabilityKind: z.enum(AVAILABILITY_KINDS).nullable(),
        }),
      ),
      nextCursor: Cursor,
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const departure = await datesOf(tx, input.departureId);
    const zone = await timezoneOf(tx);

    const window = assignmentWindow(departure, zone, {
      startsAt: input.startsLocal ? localInstant(input.startsLocal, zone) : undefined,
      endsAt: input.endsLocal ? localInstant(input.endsLocal, zone) : undefined,
    });

    const firstConflict = tx
      .select({ departureId: assignments.departureId, code: departures.code })
      .from(assignments)
      .innerJoin(departures, eq(departures.id, assignments.departureId))
      .where(and(eq(assignments.resourceId, resources.id), activeAssignmentsIn(window)))
      .orderBy(asc(assignments.startsAt), asc(assignments.id))
      .limit(1)
      .as('first_conflict');

    const unavailability = unavailabilityQuery(tx, resources.id, window).as('first_unavailability');
    const page = resourcePage(input.cursor);

    const rows = await tx
      .select({
        ...resource,
        capacity: resources.capacity,
        languages: resources.languages,
        conflictDepartureId: firstConflict.departureId,
        conflictDepartureCode: firstConflict.code,
        unavailabilityKind: unavailability.kind,
      })
      .from(resources)
      .leftJoinLateral(firstConflict, sql`true`)
      .leftJoinLateral(unavailability, sql`true`)
      .where(
        and(
          eq(resources.status, 'active'),
          input.type ? eq(resources.type, input.type) : undefined,
          input.minimumSeats === undefined
            ? undefined
            : and(eq(resources.type, 'vehicle'), gte(resources.capacity, input.minimumSeats)),
          input.language
            ? and(
                eq(resources.type, 'guide'),
                sql`exists (select 1 from unnest(${resources.languages}) as language where lower(language) = lower(${input.language}))`,
              )
            : undefined,
          searchSql(input.search, resources.name),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return { ...window, ...localWindow(window, zone), ...pageOf(rows, input.limit) };
  });

const ScheduleType = z.enum(['vehicle', 'guide', 'driver']);

const Slot = z.object({
  id: Id,
  resourceId: Id,
  startsAt: z.date(),
  endsAt: z.date(),
  startsLocal: LocalTime,
  endsLocal: LocalTime,
});

const blocksIn = (tx: Tx, ids: string[], window: { startsAt: Date; endsAt: Date }) =>
  tx
    .select({
      id: unavailable.id,
      resourceId: unavailable.resourceId,
      kind: unavailable.kind,
      status: unavailable.status,
      startsAt: unavailable.startsAt,
      endsAt: unavailable.endsAt,
    })
    .from(unavailable)
    .where(
      and(
        inArray(unavailable.resourceId, ids),
        inArray(unavailable.status, OPEN_AVAILABILITY),
        unavailabilityIn(window),
      ),
    )
    .orderBy(asc(unavailable.startsAt), asc(unavailable.id));

const mondayOf = (day: string) => {
  const date = Temporal.PlainDate.from(day);

  return date.subtract({ days: date.dayOfWeek - 1 }).toString();
};

export const week = reads(PERMISSIONS.view)
  .route({
    summary: 'Get weekly assignments and unavailability in the organisation time zone',
  })
  .input(
    Page.extend({ date: Day.optional(), type: ScheduleType.optional(), search: Short.optional() }),
  )
  .output(
    z.object({
      items: z.array(ResourceRow),
      nextCursor: Cursor,
      timezone: z.string(),
      previous: Day,
      next: Day,
      days: z.array(z.object({ date: Day, startsAt: z.date(), endsAt: z.date() })),
      assignments: z.array(Slot.extend({ departureId: Id, departureCode: z.string() })),
      unavailability: z.array(
        Slot.extend({ kind: z.enum(AVAILABILITY_KINDS), status: z.enum(AVAILABILITY_STATUSES) }),
      ),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const timezone = await timezoneOf(tx);
    const monday = mondayOf(input.date ?? dayIn(timezone));
    const previous = addDays(monday, -7);
    const next = addDays(monday, 7);

    const days = Array.from({ length: 7 }, (_value, index) => ({
      date: addDays(monday, index),
      startsAt: startOfDay(addDays(monday, index), timezone),
      endsAt: startOfDay(addDays(monday, index + 1), timezone),
    }));

    const page = resourcePage(input.cursor);

    const rows = await tx
      .select(resource)
      .from(resources)
      .where(
        and(
          input.type
            ? eq(resources.type, input.type)
            : inArray(resources.type, ScheduleType.options),
          searchSql(input.search, resources.name),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    const result = pageOf(rows, input.limit);

    const ids = result.items.map(({ id }) => id);
    const window = { startsAt: startOfDay(monday, timezone), endsAt: startOfDay(next, timezone) };

    const scheduled = await tx
      .select({
        id: assignments.id,
        resourceId: assignments.resourceId,
        departureId: assignments.departureId,
        departureCode: departures.code,
        startsAt: assignments.startsAt,
        endsAt: assignments.endsAt,
      })
      .from(assignments)
      .innerJoin(departures, eq(departures.id, assignments.departureId))
      .where(and(inArray(assignments.resourceId, ids), activeAssignmentsIn(window)))
      .orderBy(asc(assignments.startsAt), asc(assignments.id));

    const blocks = await blocksIn(tx, ids, window);

    return {
      ...result,
      timezone,
      previous,
      next,
      days,
      assignments: scheduled.map((row) => ({ ...row, ...localWindow(row, timezone) })),
      unavailability: blocks.map((row) => ({ ...row, ...localWindow(row, timezone) })),
    };
  });
