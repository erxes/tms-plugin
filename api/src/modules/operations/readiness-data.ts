import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { supplierCommitments } from '#/db/schema/commitments.ts';
import { assignments, resources } from '#/db/schema/operations.ts';
import { tasks } from '#/db/schema/tasks.ts';
import { dayIn } from '#/lib/days.ts';
import type { DepartureRow } from '../departures/capacity.ts';
import { loadDeparture } from '../departures/departures.ts';
import { unavailabilityOnDepartures } from '../resources/availability-conflicts.ts';
import { timezoneOf } from '../settings/settings.ts';
import { evaluateReadiness } from './readiness-model.ts';
import { found } from '../shared.ts';

export type ReadinessDeparture = Pick<
  DepartureRow,
  'id' | 'status' | 'startDate' | 'endDate' | 'minParticipants' | 'fitPlanReviewedAt'
> & { confirmedSeats: number };

const checklistCounts = (tx: Tx, ids: string[], asOf: Date) =>
  tx
    .select({
      departureId: tasks.departureId,
      total: sql<number>`count(*) filter (where ${tasks.required})`.mapWith(Number),
      done: sql<number>`count(*) filter (where ${tasks.required} and ${tasks.status} = 'completed')`.mapWith(
        Number,
      ),
      overdue:
        sql<number>`count(*) filter (where ${tasks.supplierCommitmentId} is null and ${tasks.status} <> 'completed' and ${tasks.dueAt} < ${asOf.toISOString()})`.mapWith(
          Number,
        ),
    })
    .from(tasks)
    .where(inArray(tasks.departureId, ids))
    .groupBy(tasks.departureId);

const liveAssignments = (tx: Tx, ids: string[]) =>
  tx
    .select({
      departureId: assignments.departureId,
      id: resources.id,
      name: resources.name,
      type: resources.type,
      capacity: resources.capacity,
      startsAt: assignments.startsAt,
      endsAt: assignments.endsAt,
    })
    .from(assignments)
    .innerJoin(resources, eq(resources.id, assignments.resourceId))
    .where(and(inArray(assignments.departureId, ids), isNull(assignments.freedAt)))
    .orderBy(asc(resources.name), asc(resources.id));

const supplierRequirements = (tx: Tx, ids: string[]) =>
  tx
    .select({
      departureId: supplierCommitments.departureId,
      startDate: supplierCommitments.startDate,
      endDate: supplierCommitments.endDate,
      status: supplierCommitments.status,
      required: supplierCommitments.required,
      quantity: supplierCommitments.quantity,
      confirmedQuantity: supplierCommitments.confirmedQuantity,
      confirmBy: supplierCommitments.confirmBy,
    })
    .from(supplierCommitments)
    .where(inArray(supplierCommitments.departureId, ids));

export interface ReadinessFacts {
  checklist: { total: number; done: number; overdue: number };
  assigned: Awaited<ReturnType<typeof liveAssignments>>;
  commitments: Awaited<ReturnType<typeof supplierRequirements>>;
  blackouts: Awaited<ReturnType<typeof unavailabilityOnDepartures>>;
}

/** Four set-based reads for any cohort. Keep notes, rates and traveller identities out of these projections. */
export const readinessFor = async <T extends ReadinessDeparture>(
  tx: Tx,
  departures: T[],
  timezone: string,
  asOf: Date,
) => {
  if (!departures.length) return [];

  const ids = departures.map(({ id }) => id);

  const checklists = new Map(
    (await checklistCounts(tx, ids, asOf)).map((row) => [row.departureId, row]),
  );

  const assigned = Map.groupBy(await liveAssignments(tx, ids), (row) => row.departureId);
  const commitments = Map.groupBy(await supplierRequirements(tx, ids), (row) => row.departureId);

  const blackouts = Map.groupBy(
    await unavailabilityOnDepartures(tx, ids),
    (row) => row.departureId,
  );

  const today = dayIn(timezone, asOf);

  return departures.map((departure) => ({
    departure,
    ...evaluateReadiness(
      departure,
      {
        checklist: checklists.get(departure.id) ?? { total: 0, done: 0, overdue: 0 },
        assigned: assigned.get(departure.id) ?? [],
        commitments: commitments.get(departure.id) ?? [],
        blackouts: blackouts.get(departure.id) ?? [],
      },
      timezone,
      today,
    ),
  }));
};

export const readinessOf = async (tx: Tx, id: string) => {
  const departure = await loadDeparture(tx, id);
  const timezone = await timezoneOf(tx);
  const [result] = await readinessFor(tx, [departure], timezone, new Date());

  const {
    blocking,
    warnings,
    ready,
    checklist: { total, done },
  } = found(result, 'No such departure');

  return { departure, blocking, warnings, ready, checklist: { total, done } };
};
