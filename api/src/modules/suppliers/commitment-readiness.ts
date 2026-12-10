import { eq, and, inArray, gte, lte, getTableColumns } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { departures } from '#/db/schema/catalog.ts';
import { supplierCommitments } from '#/db/schema/commitments.ts';
import { dayIn } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { found } from '../shared.ts';
import { commitmentColumns, type CommitmentRow } from './commitment-model.ts';
import { endOfService, startOfService, withinDeparture } from './commitment-terms.ts';

const { orgId, ...departureColumns } = getTableColumns(departures);

/** Share the row lock used by readiness sign-off, departure start, reschedule and cancellation. */
export const lockCommitmentDeparture = async (tx: Tx, id: string) =>
  found(
    (
      await tx.select(departureColumns).from(departures).where(eq(departures.id, id)).for('update')
    )[0],
    'No such departure',
  );

const requiresConfirmation = (row: CommitmentRow) =>
  row.status !== 'confirmed' || !row.quantity || (row.confirmedQuantity ?? 0) < row.quantity;

const outstanding = (row: CommitmentRow) => requiresConfirmation(row) && row.status !== 'cancelled';

export const requestOverdue = (row: CommitmentRow, today: string) =>
  Boolean(row.confirmBy && row.confirmBy < today && outstanding(row) && row.status !== 'rejected');

const notice = (reason: string, count: number) => ({ reason, params: { count } });

export const supplierReadiness = async (
  tx: Tx,
  departure: { id: string; status: string; startDate: string; endDate: string },
) => {
  const rows = await tx
    .select(commitmentColumns)
    .from(supplierCommitments)
    .where(eq(supplierCommitments.departureId, departure.id));

  if (departure.status === 'cancelled') {
    const open = rows.filter((row) =>
      ['requested', 'confirmed', 'reconfirmation_required'].includes(row.status),
    ).length;

    return {
      blocking: [],
      warnings: open
        ? [
            notice(
              'Record the supplier outcome for {{count}} services on this cancelled departure.',
              open,
            ),
          ]
        : [],
    };
  }

  const unresolved = rows.filter(
    (row) => requiresConfirmation(row) || !withinDeparture(row, departure),
  );

  const blocking = unresolved.filter((row) => row.required).length;

  const optional = unresolved.filter(
    (row) => !row.required && !['cancelled', 'rejected'].includes(row.status),
  ).length;

  const today = rows.some((row) => row.confirmBy) ? dayIn(await timezoneOf(tx)) : '';
  const overdue = rows.filter((row) => requestOverdue(row, today)).length;

  return {
    blocking: blocking
      ? [
          notice(
            'Confirm the dates and full quantities for {{count}} required supplier services.',
            blocking,
          ),
        ]
      : [],
    warnings: [
      ...(optional
        ? [notice('{{count}} optional supplier services are outstanding.', optional)]
        : []),
      ...(overdue
        ? [notice('{{count}} supplier services passed their confirmation deadline.', overdue)]
        : []),
    ],
  };
};

type CapacityRow = CommitmentRow & {
  serviceCapacity: number | null;
  serviceUnit: string | null;
};

/** Exact peak of overlapping confirmed quantities, in thousandths, over this booked window. */
const overCapacity = (row: CapacityRow, candidates: CommitmentRow[]) => {
  if (
    row.status !== 'confirmed' ||
    !row.serviceId ||
    !row.serviceCapacity ||
    row.unit !== row.serviceUnit
  )
    return false;

  const start = startOfService(row);
  const end = endOfService(row);

  const booked = candidates.filter(
    (other) =>
      other.serviceId === row.serviceId &&
      other.unit === row.unit &&
      startOfService(other) < end &&
      endOfService(other) > start,
  );

  const changes = booked
    .flatMap((other) => {
      const from = startOfService(other);
      const to = endOfService(other);
      const units = Math.round((other.confirmedQuantity ?? 0) * 1000);

      return [
        { at: from < start ? start : from, units },
        { at: to > end ? end : to, units: -units },
      ];
    })
    .toSorted((a, b) => a.at.localeCompare(b.at) || a.units - b.units);

  const capacity = row.serviceCapacity * 1000;
  let used = 0;

  return changes.some(({ units }) => {
    used += units;

    return used > capacity;
  });
};

export const serviceCapacityWarnings = async (tx: Tx, rows: CapacityRow[]) => {
  const scoped = rows.filter(
    (row) => row.status === 'confirmed' && row.serviceId && row.serviceCapacity,
  );

  const from = scoped
    .map(({ startDate }) => startDate)
    .toSorted()
    .at(0);

  const to = scoped
    .map(({ endDate }) => endDate)
    .toSorted()
    .at(-1);

  if (!from || !to) return new Set<string>();

  const confirmed = await tx
    .select(commitmentColumns)
    .from(supplierCommitments)
    .where(
      and(
        inArray(
          supplierCommitments.serviceId,
          scoped.flatMap((row) => (row.serviceId ? [row.serviceId] : [])),
        ),
        eq(supplierCommitments.status, 'confirmed'),
        gte(supplierCommitments.endDate, from),
        lte(supplierCommitments.startDate, to),
      ),
    );

  return new Set(scoped.filter((row) => overCapacity(row, confirmed)).map((row) => row.id));
};
