import { and, asc, eq, getTableColumns, gt, lt, ne } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures } from '#/db/schema/catalog.ts';
import { assignments, resources } from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { lockDeparture, seatsOf } from '../departures/capacity.ts';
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

/** One resource's assignments overlapping a window, other than `except`. */
const overlapping = (tx: Tx, resourceId: string, startsAt: Date, endsAt: Date, except?: string) =>
  joined(tx).where(
    and(
      eq(assignments.resourceId, resourceId),
      lt(assignments.startsAt, endsAt),
      gt(assignments.endsAt, startsAt),
      except ? ne(assignments.id, except) : undefined,
    ),
  );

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

/**
 * Books a resource for a departure. With the resource locked, an overlapping
 * window of the same resource is refused (RESOURCE_CONFLICT), and a vehicle
 * must seat the confirmed passengers.
 */
const assign = writes(PERMISSIONS.resourceManage)
  .input(
    z
      .object({
        departureId: Id,
        resourceId: Id,
        role: Short.default(''),
        /** Default: the departure's first day to the end of its last, UTC. */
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
    const startsAt = input.startsAt ?? new Date(`${departure.startDate}T00:00:00Z`);
    const endsAt = input.endsAt ?? new Date(`${departure.endDate}T23:59:59Z`);

    if (resource.status !== 'active') throw conflict(`${resource.name} is ${resource.status}`);

    const [clash] = await overlapping(tx, resource.id, startsAt, endsAt);

    if (clash) {
      throw conflict(`${resource.name} is already on ${clash.departureCode} at that time`, {
        code: 'RESOURCE_CONFLICT',
        assignmentId: clash.id,
        departureId: clash.departureId,
      });
    }

    if (resource.type === 'vehicle' && resource.capacity !== null) {
      const { confirmed } = await seatsOf(tx, departure.id);

      if (resource.capacity < confirmed) {
        throw conflict(
          `${resource.name} seats ${resource.capacity}; ${confirmed} passengers are confirmed`,
        );
      }
    }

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
