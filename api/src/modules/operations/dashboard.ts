import { and, asc, eq, gte, lte, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import { displayTourName } from '../tours/private-content.ts';
import { departureInChannel } from '../distribution/allocation.ts';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { departures, tours, DEPARTURE_STATUSES } from '#/db/schema/catalog.ts';
import { addDays, dateTimeIn, dayIn, daysBetween } from '#/lib/days.ts';
import { readsSnapshot } from '#/orpc.ts';
import { confirmedPassengerCounts } from '../departures/capacity.ts';
import {
  AssignedFollowUp,
  assignedFollowUps,
  dashboardFollowUps,
} from '../suppliers/follow-up-tasks.ts';
import { Departure } from '../departures/departures.ts';
import { timezoneOf } from '../settings/settings.ts';
import { Day, Id, Notice, pageOf, refuse } from '../shared.ts';
import { readinessFor } from './readiness-data.ts';

const MAX_DAYS = 90;
const MAX_DEPARTURES = 1000;
const RISK = ['ready', 'at_risk', 'blocked'] as const;
const Risk = z.enum(RISK);
const Status = z.enum(DEPARTURE_STATUSES);
const Resource = z.object({ id: Id, name: z.string() });
const Suppliers = z.object({ outstanding: z.int(), partial: z.int(), overdue: z.int() });

const SupplierFollowUps = z.object({
  scheduled: z.int(),
  dueSoon: z.int(),
  overdue: z.int(),
  reconfirmation: z.int(),
  resolved: z.int(),
});

const NO_FOLLOW_UPS = { scheduled: 0, dueSoon: 0, overdue: 0, reconfirmation: 0, resolved: 0 };

const Row = Departure.pick({
  id: true,
  tourId: true,
  code: true,
  startDate: true,
  endDate: true,
  departureTime: true,
  returnTime: true,
  status: true,
  readyAt: true,
}).extend({
  tourName: z.string(),
  confirmedPassengers: z.int(),
  risk: Risk,
  blocking: z.array(Notice),
  warnings: z.array(Notice),
  overdueTasks: z.int(),
  suppliers: Suppliers,
  supplierFollowUps: SupplierFollowUps,
  vehicles: z.array(Resource),
  guides: z.array(Resource),
  drivers: z.array(Resource),
  conflicts: z.array(Resource),
  advisories: z.array(Resource),
});

const Input = z.object({
  from: Day.optional(),
  to: Day.optional(),
  tourId: Id.optional(),
  channelId: Id.optional(),
  status: Status.optional(),
  risk: Risk.optional(),
  cursor: Id.optional(),
  limit: z.int().min(1).max(50).default(20),
});

type Filter = z.infer<typeof Input>;

const Summary = z.object({
  total: z.int(),
  today: z.int(),
  nextSeven: z.int(),
  nextThirty: z.int(),
  ready: z.int(),
  atRisk: z.int(),
  blocked: z.int(),
  overdueTasks: z.int(),
  supplierConfirmations: z.int(),
  supplierFollowUps: SupplierFollowUps,
  resourceConflicts: z.int(),
});

const dateWindow = ({ from, to }: Filter, today: string) => {
  const first = from ?? (to && to < today ? addDays(to, -29) : today);
  const last = to ?? addDays(first, 29);
  const span = daysBetween(first, last);

  if (span < 0 || span >= MAX_DAYS)
    throw refuse(
      'BAD_REQUEST',
      'Choose a date range of up to {{days}} days, with the earlier date first.',
      { days: MAX_DAYS },
    );

  return { from: first, to: last };
};

const departuresIn = async (
  tx: Tx,
  { status, tourId, channelId }: Filter,
  { from, to }: ReturnType<typeof dateWindow>,
) => {
  const rows = await tx
    .select({
      id: departures.id,
      tourId: departures.tourId,
      tourName: displayTourName,
      code: departures.code,
      status: departures.status,
      startDate: departures.startDate,
      endDate: departures.endDate,
      departureTime: departures.departureTime,
      returnTime: departures.returnTime,
      minParticipants: departures.minParticipants,
      fitPlanReviewedAt: departures.fitPlanReviewedAt,
      readyAt: departures.readyAt,
    })
    .from(departures)
    .innerJoin(tours, eq(tours.id, departures.tourId))
    .where(
      and(
        departureInChannel(tx, channelId),
        lte(departures.startDate, to),
        gte(departures.endDate, from),
        status
          ? eq(departures.status, status)
          : notInArray(departures.status, ['completed', 'cancelled']),
        tourId ? eq(departures.tourId, tourId) : undefined,
      ),
    )
    .orderBy(asc(departures.startDate), asc(departures.departureTime), asc(departures.id))
    .limit(MAX_DEPARTURES + 1);

  if (rows.length > MAX_DEPARTURES)
    throw refuse('BAD_REQUEST', 'Too many departures. Shorten the date range or select a tour.');

  return rows;
};

type DashboardDeparture = Awaited<ReturnType<typeof departuresIn>>[number] & {
  confirmedSeats: number;
  confirmedPassengers: number;
};

type Result = Awaited<ReturnType<typeof readinessFor<DashboardDeparture>>>[number];

const uniqueResources = (rows: { id: string; name: string }[]) => [
  ...new Map(rows.map(({ id, name }) => [id, { id, name }])).values(),
];

const rowOf = ({
  departure,
  assigned,
  blocking,
  warnings,
  ready,
  checklist,
  supplier,
  conflicts,
  advisories,
}: Result): Omit<z.infer<typeof Row>, 'supplierFollowUps'> => {
  const { minParticipants, fitPlanReviewedAt, confirmedSeats, ...summaryFields } = departure;
  const byType = Map.groupBy(assigned, ({ type }) => type);
  const { outstanding, partial, overdue } = supplier;

  return {
    ...summaryFields,
    risk: !ready ? 'blocked' : warnings.length ? 'at_risk' : 'ready',
    blocking,
    warnings,
    overdueTasks: checklist.overdue,
    suppliers: { outstanding, partial, overdue },
    vehicles: uniqueResources(byType.get('vehicle') ?? []),
    guides: uniqueResources(byType.get('guide') ?? []),
    drivers: uniqueResources(byType.get('driver') ?? []),
    conflicts: uniqueResources(conflicts),
    advisories: uniqueResources(advisories),
  };
};

const summarize = (
  rows: z.infer<typeof Row>[],
  today: string,
  dates: ReturnType<typeof dateWindow>,
) => {
  const weekEnd = addDays(today, 6);
  const monthEnd = addDays(today, 29);

  const summary = {
    total: rows.length,
    today: 0,
    nextSeven: 0,
    nextThirty: 0,
    ready: 0,
    atRisk: 0,
    blocked: 0,
    overdueTasks: 0,
    supplierConfirmations: 0,
    supplierFollowUps: { ...NO_FOLLOW_UPS },
    resourceConflicts: 0,
  };

  for (const row of rows) {
    if (dates.to >= today && row.endDate >= today) {
      if (dates.from <= today && row.startDate <= today) summary.today++;

      if (dates.from <= weekEnd && row.startDate <= weekEnd) summary.nextSeven++;

      if (dates.from <= monthEnd && row.startDate <= monthEnd) summary.nextThirty++;
    }

    if (row.risk === 'ready') summary.ready++;

    if (row.risk === 'at_risk') summary.atRisk++;

    if (row.risk === 'blocked') summary.blocked++;
    summary.overdueTasks += row.overdueTasks;
    summary.supplierConfirmations += row.suppliers.outstanding;
    summary.supplierFollowUps.scheduled += row.supplierFollowUps.scheduled;
    summary.supplierFollowUps.dueSoon += row.supplierFollowUps.dueSoon;
    summary.supplierFollowUps.overdue += row.supplierFollowUps.overdue;
    summary.supplierFollowUps.reconfirmation += row.supplierFollowUps.reconfirmation;
    summary.supplierFollowUps.resolved += row.supplierFollowUps.resolved;
    summary.resourceConflicts += row.conflicts.length;
  }

  return summary;
};

const dashboardRows = async (
  tx: Tx,
  input: Filter,
  dates: ReturnType<typeof dateWindow>,
  timezone: string,
  asOf: Date,
) => {
  const candidates = await departuresIn(tx, input, dates);

  const riskCounts = { ready: 0, at_risk: 0, blocked: 0 };

  if (!candidates.length) return { riskCounts, rows: [] };

  const passengers = new Map(
    (
      await confirmedPassengerCounts(
        tx,
        candidates.map(({ id }) => id),
      )
    ).map((row) => [row.departureId, row]),
  );

  const withPassengers = candidates.map((departure) => {
    const counts = passengers.get(departure.id);

    return {
      ...departure,
      confirmedSeats: counts?.seats ?? 0,
      confirmedPassengers: counts?.passengers ?? 0,
    };
  });

  const evaluated = (await readinessFor(tx, withPassengers, timezone, asOf)).map(rowOf);

  // Keep the other readiness choices visible when the current one has no matches.
  for (const row of evaluated) riskCounts[row.risk]++;

  const rows = evaluated.filter((row) => !input.risk || row.risk === input.risk);

  if (!rows.length) return { riskCounts, rows: [] };

  const followUps = await dashboardFollowUps(
    tx,
    rows.map(({ id }) => id),
    { timezone, today: dayIn(timezone, asOf) },
  );

  return {
    riskCounts,
    rows: rows.map((row) => ({
      ...row,
      supplierFollowUps: followUps.get(row.id) ?? NO_FOLLOW_UPS,
    })),
  };
};

export const dashboard = readsSnapshot(PERMISSIONS.view)
  .route({
    summary: 'List departure operations and current readiness with matching filtered totals',
  })
  .input(Input)
  .output(
    z.object({
      timezone: z.string(),
      checkedLocal: z.string(),
      from: Day,
      to: Day,
      summary: Summary,
      riskCounts: z.record(Risk, z.int()),
      assignedSupplierFollowUps: z.array(AssignedFollowUp),
      items: z.array(Row),
      nextCursor: Id.nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const refreshedAt = new Date();
    const timezone = await timezoneOf(tx);
    const today = dayIn(timezone, refreshedAt);
    const dates = dateWindow(input, today);
    const { rows, riskCounts } = await dashboardRows(tx, input, dates, timezone, refreshedAt);
    const after = input.cursor ? rows.findIndex(({ id }) => id === input.cursor) + 1 : 0;

    if (input.cursor && !after)
      throw refuse(
        'CONFLICT',
        'The departure list has changed. Refresh to return to the first page.',
      );

    return {
      timezone,
      checkedLocal: dateTimeIn(refreshedAt, timezone),
      ...dates,
      riskCounts,
      summary: summarize(rows, today, dates),
      assignedSupplierFollowUps: await assignedFollowUps(tx, member.userId, today, input.channelId),
      ...pageOf(rows.slice(after), input.limit),
    };
  });
