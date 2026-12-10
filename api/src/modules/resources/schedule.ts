import { and, asc, count, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings, passengers, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { assignments, resources, RESOURCE_TYPES } from '#/db/schema/operations.ts';
import { addDays, dayIn, startOfDay } from '#/lib/days.ts';
import { reads } from '#/orpc.ts';
import { timezoneOf } from '../settings/settings.ts';
import { Day, found, Id, keyset, Page, pageOf, refuse, searchSql, Short } from '../shared.ts';
import { activeAssignmentsIn, assignmentWindow, localWindow } from './assignment-window.ts';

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

const LocalTime = z.iso
  .datetime({ local: true, precision: -1 })
  .refine((time) => !time.endsWith('Z'));

const instantIn = (time: string | undefined, zone: string) => {
  if (!time) return undefined;

  try {
    const local = Temporal.PlainDateTime.from(time);

    return new Date(local.toZonedDateTime(zone, { disambiguation: 'reject' }).epochMilliseconds);
  } catch (cause) {
    throw refuse(
      'BAD_REQUEST',
      'Choose a time that occurs once in {{timezone}}',
      { timezone: zone },
      { cause },
    );
  }
};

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
        }),
      ),
      nextCursor: Cursor,
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const departure = await datesOf(tx, input.departureId);
    const zone = await timezoneOf(tx);

    const window = assignmentWindow(departure, zone, {
      startsAt: instantIn(input.startsLocal, zone),
      endsAt: instantIn(input.endsLocal, zone),
    });

    const firstConflict = tx
      .select({ departureId: assignments.departureId, code: departures.code })
      .from(assignments)
      .innerJoin(departures, eq(departures.id, assignments.departureId))
      .where(and(eq(assignments.resourceId, resources.id), activeAssignmentsIn(window)))
      .orderBy(asc(assignments.startsAt), asc(assignments.id))
      .limit(1)
      .as('first_conflict');

    const page = resourcePage(input.cursor);

    const rows = await tx
      .select({
        ...resource,
        capacity: resources.capacity,
        languages: resources.languages,
        conflictDepartureId: firstConflict.departureId,
        conflictDepartureCode: firstConflict.code,
      })
      .from(resources)
      .leftJoinLateral(firstConflict, sql`true`)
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

const mondayOf = (day: string) => {
  const date = Temporal.PlainDate.from(day);

  return date.subtract({ days: date.dayOfWeek - 1 }).toString();
};

export const week = reads(PERMISSIONS.view)
  .route({
    summary: 'Get a week of vehicle, guide and driver assignments in the organisation time zone',
  })
  .input(Page.extend({ date: Day.optional(), type: ScheduleType.optional() }))
  .output(
    z.object({
      items: z.array(ResourceRow),
      nextCursor: Cursor,
      timezone: z.string(),
      previous: Day,
      next: Day,
      days: z.array(z.object({ date: Day, startsAt: z.date(), endsAt: z.date() })),
      assignments: z.array(
        z.object({
          id: Id,
          resourceId: Id,
          departureId: Id,
          departureCode: z.string(),
          startsAt: z.date(),
          endsAt: z.date(),
          startsLocal: LocalTime,
          endsLocal: LocalTime,
        }),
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
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    const result = pageOf(rows, input.limit);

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
      .where(
        and(
          inArray(
            assignments.resourceId,
            result.items.map(({ id }) => id),
          ),
          activeAssignmentsIn({
            startsAt: startOfDay(monday, timezone),
            endsAt: startOfDay(next, timezone),
          }),
        ),
      )
      .orderBy(asc(assignments.startsAt), asc(assignments.id));

    return {
      ...result,
      timezone,
      previous,
      next,
      days,
      assignments: scheduled.map((row) => ({ ...row, ...localWindow(row, timezone) })),
    };
  });
