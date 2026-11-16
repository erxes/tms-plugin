import { and, asc, eq, getTableColumns, gt, lt, ne } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { assignments, resources } from '#/db/schema/operations.ts';
import { endOfDay, shiftDays, startOfDay } from '#/lib/days.ts';
import { inOrder } from '#/lib/sequence.ts';
import { reads, writes } from '#/orpc.ts';
import { lockDeparture } from '../departures/capacity.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found, Id, Short, Text } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(assignments);
const { orgId: _resourceOrg, ...resourceColumns } = getTableColumns(resources);

const Assignment = createSelectSchema(assignments)
  .omit({ orgId: true })
  .extend({ resourceName: z.string(), resourceType: z.string(), departureCode: z.string() });

const lockResource = async (tx: Tx, id: string) =>
  found(
    (await tx.select(resourceColumns).from(resources).where(eq(resources.id, id)).for('update'))[0],
    'No such resource',
  );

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

interface Slot {
  resourceId: string;
  startsAt: Date;
  endsAt: Date;
  exceptDepartureId?: string;
}

const assertFree = async (tx: Tx, resourceName: string, slot: Slot) => {
  const [clash] = await joined(tx).where(
    and(
      eq(assignments.resourceId, slot.resourceId),
      lt(assignments.startsAt, slot.endsAt),
      gt(assignments.endsAt, slot.startsAt),
      slot.exceptDepartureId ? ne(assignments.departureId, slot.exceptDepartureId) : undefined,
    ),
  );

  if (clash) {
    throw conflict(`${resourceName} is already on ${clash.departureCode} at that time`, {
      code: 'RESOURCE_CONFLICT',
      assignmentId: clash.id,
      departureId: clash.departureId,
    });
  }
};

export const moveAssignments = async (tx: Tx, departureId: string, days: number) => {
  const zone = await timezoneOf(tx);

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
    const endsAt = shiftDays(assignment.endsAt, days, zone);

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
  .input(
    z.object({
      departureId: Id.optional(),
      resourceId: Id.optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    }),
  )
  .output(z.array(Assignment))
  .handler(async ({ input, context: { tx } }) =>
    joined(tx)
      .where(
        and(
          input.departureId ? eq(assignments.departureId, input.departureId) : undefined,
          input.resourceId ? eq(assignments.resourceId, input.resourceId) : undefined,
          input.to ? lt(assignments.startsAt, input.to) : undefined,
          input.from ? gt(assignments.endsAt, input.from) : undefined,
        ),
      )
      .orderBy(asc(assignments.startsAt))
      .limit(1000),
  );

const assign = writes(PERMISSIONS.resourceManage)
  .input(
    z
      .object({
        departureId: Id,
        resourceId: Id,
        role: Short.default(''),
        startsAt: z.coerce.date().optional(),
        endsAt: z.coerce.date().optional(),
        notes: Text.default(''),
      })
      .refine(
        (input) => !input.startsAt || !input.endsAt || input.startsAt < input.endsAt,
        'An assignment ends after it starts',
      ),
  )
  .output(Assignment)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockDeparture(tx, input.departureId);

    if (departure.status === 'completed' || departure.status === 'cancelled') {
      throw conflict(`The departure is ${departure.status}`);
    }

    const resource = await lockResource(tx, input.resourceId);
    const zone = await timezoneOf(tx);
    const startsAt = input.startsAt ?? startOfDay(departure.startDate, zone);
    const endsAt = input.endsAt ?? endOfDay(departure.endDate, zone);

    if (resource.status !== 'active') throw conflict(`${resource.name} is ${resource.status}`);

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
      summary: `${resource.name} assigned to ${departure.code}`,
      actorUserId: member.userId,
    });

    return found(
      (await joined(tx).where(eq(assignments.id, assignment.id)))[0],
      'No such assignment',
    );
  });

const release = writes(PERMISSIONS.resourceManage)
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

export const assignmentProcedures = { list, assign, release };
