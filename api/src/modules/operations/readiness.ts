import { and, asc, count, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { assignments, resources, tasks } from '#/db/schema/operations.ts';
import { ATTENDANCE, bookings, passengers, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { reads, writes } from '#/orpc.ts';
import { addonsByPassenger } from '../addons/model.ts';
import { Passenger, passengerColumns, visible } from '../bookings/model.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { Departure, loadDeparture } from '../departures/departures.ts';
import { unavailabilityOnDeparture } from '../resources/availability-conflicts.ts';
import { lockDepartureResources } from '../resources/resource-lock.ts';
import { assignmentWindow } from '../resources/assignment-window.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, Id, Notice } from '../shared.ts';
import { supplierReadiness } from '../suppliers/commitment-readiness.ts';
import { vehicleCoverage } from './vehicle-coverage.ts';

type Note = z.infer<typeof Notice>;

const note = (reason: string, params: Note['params'] = {}): Note => ({ reason, params });

/**
 * What stands between a departure and "ready". `blocking` must be empty to
 * sign off; `warnings` are shown but don't stop it. Readiness is separate
 * from bookings being confirmed.
 */
export const readinessOf = async (tx: Tx, departureId: string) => {
  const departure = await loadDeparture(tx, departureId);

  const [checklist] = await tx
    .select({
      total: count(),
      done: sql<number>`count(*) filter (where ${tasks.status} = 'completed')`.mapWith(Number),
    })
    .from(tasks)
    .where(and(eq(tasks.departureId, departureId), eq(tasks.required, true)));

  const assigned = await tx
    .select({
      type: resources.type,
      capacity: resources.capacity,
      startsAt: assignments.startsAt,
      endsAt: assignments.endsAt,
    })
    .from(assignments)
    .innerJoin(resources, eq(resources.id, assignments.resourceId))
    .where(and(eq(assignments.departureId, departureId), isNull(assignments.freedAt)));

  const vehicles = assigned.filter((row) => row.type === 'vehicle');

  const coverage = vehicles.length
    ? vehicleCoverage(vehicles, assignmentWindow(departure, await timezoneOf(tx), {}))
    : null;

  const total = checklist?.total ?? 0;
  const done = checklist?.done ?? 0;

  const open = total - done;
  const confirmed = departure.confirmedSeats;

  const supplier = await supplierReadiness(tx, departure);

  const conflicts = await unavailabilityOnDeparture(tx, departureId);

  const blocking = [
    ...supplier.blocking,
    conflicts.length
      ? note('Resolve conflicting resource unavailability before departure ({{resources}}).', {
          resources: conflicts.map(({ name }) => name).join(', '),
        })
      : null,
    departure.fitPlanReviewedAt && confirmed === 0
      ? note('Confirm the FIT booking before marking this departure ready.')
      : null,
    open > 0
      ? note(
          open === 1
            ? '1 of {{total}} checklist tasks is open'
            : '{{open}} of {{total}} checklist tasks are open',
          { open, total },
        )
      : null,
    coverage && coverage.minimumSeats < confirmed
      ? note(
          'Vehicle capacity drops to {{seats}} during an assignment. Required capacity is {{confirmed}}.',
          {
            seats: coverage.minimumSeats,
            confirmed,
          },
        )
      : null,
  ].filter((item) => item !== null);

  const warnings = [
    ...supplier.warnings,
    coverage?.hasGap
      ? note('Part of the departure has no vehicle assigned. Check whether transport is needed.')
      : null,
    confirmed < departure.minParticipants
      ? note(
          confirmed === 1
            ? '1 confirmed passenger, below the minimum of {{minimum}}'
            : '{{confirmed}} confirmed passengers, below the minimum of {{minimum}}',
          { confirmed, minimum: departure.minParticipants },
        )
      : null,
    assigned.some((row) => row.type === 'guide') ? null : note('No guide assigned'),
  ].filter((item) => item !== null);

  return {
    departure,
    checklist: { total, done },
    blocking,
    warnings,
    ready: blocking.length === 0,
  };
};

const Readiness = z.object({
  departure: Departure,
  checklist: z.object({ total: z.int(), done: z.int() }),
  blocking: z.array(Notice),
  warnings: z.array(Notice),
  ready: z.boolean(),
});

const get = reads(PERMISSIONS.view)
  .route({
    summary:
      "Get a departure's readiness: required checklist tasks done, what blocks sign-off and warnings",
  })
  .input(z.object({ id: Id }))
  .output(Readiness)
  .handler(async ({ input, context: { tx } }) => readinessOf(tx, input.id));

/** Operations sign off the departure: every checklist task is done. */
const markReady = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      'Sign a departure off as ready once nothing blocks it, or take the sign-off back, and write audit',
  })
  .input(z.object({ id: Id, ready: z.boolean().default(true) }))
  .output(Readiness)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.id);

    if (!['draft', 'open', 'closed'].includes(departure.status)) {
      throw conflict("A {{status}} departure's readiness can't change", {
        status: departure.status,
      });
    }

    if (input.ready) {
      await lockDepartureResources(tx, departure.id);

      const { blocking } = await readinessOf(tx, departure.id);

      if (blocking.length) throw conflict('Not ready: {{blocking}}', { blocking });
    }

    await tx
      .update(departures)
      .set(
        input.ready
          ? { readyAt: new Date(), readyBy: member.userId }
          : { readyAt: null, readyBy: null },
      )
      .where(eq(departures.id, departure.id));
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: input.ready ? 'tms.departure.ready' : 'tms.departure.not_ready',
      targetType: 'departure',
      targetId: departure.id,
      targetLabel: departure.code,
    });

    return readinessOf(tx, departure.id);
  });

const ManifestRow = Passenger.extend({
  bookingNumber: z.string(),
  bookingStatus: z.string(),
  /** The per-passenger add-ons they take, so a guide knows who joins an optional excursion. */
  addons: z.array(z.object({ name: z.string(), quantity: z.int(), dayNumber: z.int().nullable() })),
});

/** Who travels: passengers of confirmed bookings (and those already on the road), by last name. */
const manifest = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "Get a departure's manifest: passengers of seat-taking bookings, by last name, with the add-ons each takes",
  })
  .input(z.object({ departureId: Id }))
  .output(z.object({ departure: Departure, passengers: z.array(ManifestRow) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await loadDeparture(tx, input.departureId);

    const rows = await tx
      .select({
        ...passengerColumns,
        bookingNumber: bookings.number,
        bookingStatus: bookings.status,
      })
      .from(passengers)
      .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
      .leftJoin(customers, eq(customers.customerId, passengers.customerId))
      .where(
        and(
          eq(passengers.departureId, input.departureId),
          inArray(bookings.status, [...SEAT_TAKING]),
        ),
      )
      .orderBy(asc(customers.lastName), asc(customers.firstName), asc(passengers.id));

    const show = visible(member);
    const extras = await addonsByPassenger(tx, departure.id);

    return {
      departure,
      passengers: rows.map(({ bookingNumber, bookingStatus, ...passenger }) => ({
        ...show(passenger),
        bookingNumber,
        bookingStatus,
        addons: (extras.get(passenger.id) ?? []).map(({ name, quantity, dayNumber }) => ({
          name,
          quantity,
          dayNumber,
        })),
      })),
    };
  });

/** Check-in or no-show once the departure has started; a booking whose every passenger missed it becomes a no-show. */
const attendance = writes(PERMISSIONS.operationManage)
  .route({
    summary:
      'Check passengers in or mark them no-show once the departure has started; a booking all missed becomes no-show',
  })
  .input(z.object({ passengerIds: z.array(Id).min(1).max(500), attendance: z.enum(ATTENDANCE) }))
  .output(z.object({ updated: z.int() }))
  .handler(async ({ input, context: { tx } }) => {
    const [waiting] = await tx
      .select({ code: departures.code, status: departures.status })
      .from(passengers)
      .innerJoin(departures, eq(departures.id, passengers.departureId))
      .where(
        and(
          inArray(passengers.id, input.passengerIds),
          notInArray(departures.status, ['in_progress', 'completed']),
        ),
      )
      .limit(1);

    if (waiting) {
      throw conflict('{{code}} is {{status}}. Check in and no-show open once it starts', {
        code: waiting.code,
        status: waiting.status,
      });
    }

    const updated = await tx
      .update(passengers)
      .set({
        attendance: input.attendance,
        checkedInAt: input.attendance === 'checked_in' ? new Date() : null,
      })
      .where(inArray(passengers.id, input.passengerIds))
      .returning({ bookingId: passengers.bookingId });

    const bookingIds = [...new Set(updated.map((row) => row.bookingId))];

    if (bookingIds.length) {
      // All missed: no-show. Someone came after all: back to its running status.
      await tx.execute(sql`
        update ${bookings} b set status = case
          when not exists (select 1 from ${passengers} p where p.booking_id = b.id and p.attendance <> 'no_show') then 'no_show'
          when b.status = 'no_show' then (select case when d.status = 'completed' then 'completed' when d.status = 'in_progress' then 'in_progress' else 'confirmed' end from ${departures} d where d.id = b.departure_id)
          else b.status end
        where b.id in ${bookingIds} and b.status in ('confirmed', 'in_progress', 'completed', 'no_show')
      `);
    }

    return { updated: updated.length };
  });

export const operationProcedures = { readiness: get, markReady, manifest, attendance };
