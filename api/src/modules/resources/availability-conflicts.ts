import { and, asc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import {
  HARD_AVAILABILITY,
  OPEN_AVAILABILITY,
  resourceUnavailability as unavailable,
} from '#/db/schema/availability.ts';
import { departures } from '#/db/schema/catalog.ts';
import { assignments, resources } from '#/db/schema/operations.ts';
import { activeAssignmentsIn, type AssignmentWindow } from './assignment-window.ts';

const hardUnavailability = inArray(unavailable.status, HARD_AVAILABILITY);

export const unavailabilityIn = ({ startsAt, endsAt }: AssignmentWindow) =>
  and(lt(unavailable.startsAt, endsAt), gt(unavailable.endsAt, startsAt));

export const unavailabilityQuery = (
  tx: Tx,
  resourceId: string | typeof resources.id,
  window: AssignmentWindow,
  exceptId?: string,
) =>
  tx
    .select({ id: unavailable.id, kind: unavailable.kind })
    .from(unavailable)
    .where(
      and(
        eq(unavailable.resourceId, resourceId),
        hardUnavailability,
        unavailabilityIn(window),
        exceptId ? ne(unavailable.id, exceptId) : undefined,
      ),
    )
    .orderBy(asc(unavailable.startsAt), asc(unavailable.id))
    .limit(1);

export const firstUnavailability = async (
  tx: Tx,
  resourceId: string,
  window: AssignmentWindow,
  exceptId?: string,
) => (await unavailabilityQuery(tx, resourceId, window, exceptId))[0];

export const assignmentClashes = (tx: Tx, resourceId: string, window: AssignmentWindow) =>
  tx
    .select({
      id: assignments.id,
      departureId: departures.id,
      departureCode: departures.code,
      startsAt: assignments.startsAt,
      endsAt: assignments.endsAt,
    })
    .from(assignments)
    .innerJoin(departures, eq(assignments.departureId, departures.id))
    .where(and(eq(assignments.resourceId, resourceId), activeAssignmentsIn(window)))
    .orderBy(asc(assignments.startsAt), asc(assignments.id));

export const unavailabilityOnDepartures = (tx: Tx, departureIds: string[]) =>
  tx
    .selectDistinct({
      departureId: assignments.departureId,
      name: resources.name,
      id: resources.id,
      advisory: sql<boolean>`${unavailable.status} = 'advisory'`,
    })
    .from(assignments)
    .innerJoin(resources, eq(resources.id, assignments.resourceId))
    .innerJoin(
      unavailable,
      and(
        eq(unavailable.resourceId, assignments.resourceId),
        inArray(unavailable.status, OPEN_AVAILABILITY),
        lt(unavailable.startsAt, assignments.endsAt),
        gt(unavailable.endsAt, assignments.startsAt),
      ),
    )
    .where(
      and(
        inArray(assignments.departureId, departureIds),
        isNull(assignments.freedAt),
        inArray(resources.type, ['guide', 'driver', 'vehicle']),
      ),
    )
    .orderBy(asc(resources.name), asc(resources.id));
