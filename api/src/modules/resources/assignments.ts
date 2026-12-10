import { and, asc, eq, getTableColumns, gt, lt, ne } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { assignments, resources } from '#/db/schema/operations.ts';
import { daysBetween, endOfDay, shiftDays } from '#/lib/days.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reads, writes } from '#/orpc.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found, Id, Short, Text } from '../shared.ts';
import { say } from '#/sentences.ts';
import {
  activeAssignmentsIn,
  assignmentWindow,
  type AssignmentWindow,
  localWindow,
} from './assignment-window.ts';
import { lockResource } from './resource-lock.ts';
import { firstUnavailability } from './availability-conflicts.ts';
import { candidates, departureSummary, week } from './schedule.ts';

const { orgId, ...columns } = getTableColumns(assignments);

const Assignment = createSelectSchema(assignments)
  .omit({ orgId: true })
  .extend({ resourceName: z.string(), resourceType: z.string(), departureCode: z.string() });

const joined = (tx: Tx) =>
  tx
    .select({
      ...columns,
      resourceName: resources.name,
      resourceType: resources.type,
      departureCode: departures.code,
    })
    .from(assignments)
    .innerJoin(resources, eq(resources.id, assignments.resourceId))
    .innerJoin(departures, eq(departures.id, assignments.departureId));

interface Slot extends AssignmentWindow {
  resourceId: string;
  exceptDepartureId?: string;
}

const assertFree = async (tx: Tx, resourceName: string, slot: Slot) => {
  const unavailable = await firstUnavailability(tx, slot.resourceId, slot);

  if (unavailable) {
    throw conflict(
      '{{resource}} has unavailability at that time',
      { resource: resourceName },
      {
        code: 'RESOURCE_UNAVAILABLE',
        resourceId: slot.resourceId,
        unavailabilityId: unavailable.id,
      },
    );
  }

  const [clash] = await joined(tx).where(
    and(
      eq(assignments.resourceId, slot.resourceId),
      activeAssignmentsIn(slot),
      slot.exceptDepartureId ? ne(assignments.departureId, slot.exceptDepartureId) : undefined,
    ),
  );

  if (clash) {
    throw conflict(
      '{{resource}} is already on {{code}} at that time',
      { resource: resourceName, code: clash.departureCode },
      {
        code: 'RESOURCE_CONFLICT',
        assignmentId: clash.id,
        departureId: clash.departureId,
      },
    );
  }
};

interface Dates {
  startDate: string;
  endDate: string;
}

/**
 * Moves a departure's assignments with its dates: each by the days its start moved, and one
 * that ran to its last day ends on the new last day, so extending it keeps them on.
 */
export const moveAssignments = async (tx: Tx, departureId: string, from: Dates, to: Dates) => {
  const zone = await timezoneOf(tx);
  const days = daysBetween(from.startDate, to.startDate);
  const lastEnd = endOfDay(from.endDate, zone).getTime();

  const own = await tx
    .select({
      id: assignments.id,
      resourceId: assignments.resourceId,
      startsAt: assignments.startsAt,
      endsAt: assignments.endsAt,
    })
    .from(assignments)
    .where(eq(assignments.departureId, departureId))
    .orderBy(asc(assignments.resourceId), asc(assignments.id));

  await inOrder(own, async (assignment) => {
    const resource = await lockResource(tx, assignment.resourceId);
    const startsAt = shiftDays(assignment.startsAt, days, zone);

    const endsAt =
      assignment.endsAt.getTime() === lastEnd
        ? endOfDay(to.endDate, zone)
        : shiftDays(assignment.endsAt, days, zone);

    if (startsAt >= endsAt) {
      throw conflict("{{resource}}'s time falls outside the new dates: release it first", {
        resource: resource.name,
      });
    }

    await assertFree(tx, resource.name, {
      resourceId: resource.id,
      startsAt,
      endsAt,
      exceptDepartureId: departureId,
    });
    await tx.update(assignments).set({ startsAt, endsAt }).where(eq(assignments.id, assignment.id));
  });

  return own.length;
};

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      'List up to 1000 resource assignments of a departure or resource, overlapping an ISO date-time range, by start',
  })
  .input(
    z.object({
      departureId: Id.optional(),
      resourceId: Id.optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    }),
  )
  .output(z.array(Assignment.extend({ startsLocal: z.string(), endsLocal: z.string() })))
  .handler(async ({ input, context: { tx } }) => {
    const timezone = await timezoneOf(tx);

    const rows = await joined(tx)
      .where(
        and(
          input.departureId ? eq(assignments.departureId, input.departureId) : undefined,
          input.resourceId ? eq(assignments.resourceId, input.resourceId) : undefined,
          input.to ? lt(assignments.startsAt, input.to) : undefined,
          input.from ? gt(assignments.endsAt, input.from) : undefined,
        ),
      )
      .orderBy(asc(assignments.startsAt))
      .limit(1000);

    return rows.map((row) => ({ ...row, ...localWindow(row, timezone) }));
  });

const assign = writes(PERMISSIONS.resourceManage)
  .route({
    summary:
      "Assign an active, free resource to a departure, by default for its whole dates in the organisation's time zone",
  })
  .input(
    z.object({
      departureId: Id,
      resourceId: Id,
      role: Short.default(''),
      startsAt: z.coerce.date().optional(),
      endsAt: z.coerce.date().optional(),
      notes: Text.default(''),
    }),
  )
  .output(Assignment)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.departureId);

    if (departure.status === 'completed' || departure.status === 'cancelled') {
      throw conflict('The departure is {{status}}', { status: departure.status });
    }

    const resource = await lockResource(tx, input.resourceId);
    const zone = await timezoneOf(tx);
    const { startsAt, endsAt } = assignmentWindow(departure, zone, input);

    if (resource.status !== 'active') {
      throw conflict('{{resource}} is {{status}}', {
        resource: resource.name,
        status: resource.status,
      });
    }

    await assertFree(tx, resource.name, { resourceId: resource.id, startsAt, endsAt });

    const [saved] = await tx
      .insert(assignments)
      .values({ ...input, startsAt, endsAt, orgId: member.orgId, createdBy: member.userId })
      .returning({ id: assignments.id });

    const assignment = found(saved, 'The assignment was not saved');

    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.resource.assigned',
      entityType: 'departure',
      entityId: departure.id,
      payload: {
        assignmentId: assignment.id,
        departureId: departure.id,
        resourceId: resource.id,
        type: resource.type,
        userId: resource.userId,
      },
      summary: say('resourceAssigned', { resource: resource.name, departure: departure.code }),
      actorUserId: member.userId,
    });

    return found(
      (await joined(tx).where(eq(assignments.id, assignment.id)))[0],
      'No such assignment',
    );
  });

const release = writes(PERMISSIONS.resourceManage)
  .route({ summary: 'Release a resource from a departure by deleting its assignment' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) =>
    found(
      (
        await tx
          .delete(assignments)
          .where(eq(assignments.id, input.id))
          .returning({ id: assignments.id })
      )[0],
      'No such assignment',
    ),
  );

export const assignmentProcedures = { list, assign, release, candidates, departureSummary, week };
