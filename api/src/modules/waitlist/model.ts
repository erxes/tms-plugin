import { and, asc, count, eq, getTableColumns, inArray, type SQL } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import { found } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(waitlist);

export const waitlistColumns = columns;

export type WaitlistRow = Omit<typeof waitlist.$inferSelect, 'orgId'>;

/** Still in line: waiting, or holding an offer. */
export const IN_LINE = ['waiting', 'offered'] as const;

export const WaitlistEntry = createSelectSchema(waitlist)
  .omit({ orgId: true, idempotencyKey: true })
  .extend({
    /** Place in line among the entries still in it, from 1; null once out of it. */
    position: z.int().nullable(),
    /** When the offer's hold lets its seats go. */
    offerExpiresAt: z.date().nullable(),
  });

export type WaitlistEntry = z.infer<typeof WaitlistEntry>;

/** How many travellers wait on (or hold an offer for) each of these departures. */
/** Each departure row with how many travellers wait for it or hold an offer. */
export const withWaitlisted = async <Row extends { id: string }>(
  tx: Tx,
  departures: Row[],
  channelId?: string,
) => {
  const rows = departures.length
    ? await tx
        .select({ departureId: waitlist.departureId, count: count() })
        .from(waitlist)
        .where(
          and(
            inArray(
              waitlist.departureId,
              departures.map((row) => row.id),
            ),
            inArray(waitlist.status, [...IN_LINE]),
            channelId ? eq(waitlist.channelId, channelId) : undefined,
          ),
        )
        .groupBy(waitlist.departureId)
    : [];

  const counts = new Map(rows.map((row) => [row.departureId, row.count]));

  return departures.map((row) => ({ ...row, waitlisted: counts.get(row.id) ?? 0 }));
};

export const loadEntry = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(waitlist).where(eq(waitlist.id, id)))[0],
    'No such waitlist entry',
  );

/**
 * Entries with their place in line and their offer's expiry, first come first.
 * The place counts everyone in line on the departure, not just the entries matched.
 */
export const entriesWhere = async (tx: Tx, where: SQL | undefined) => {
  const rows = await tx
    .select({ ...columns, offerExpiresAt: holds.expiresAt })
    .from(waitlist)
    .leftJoin(holds, eq(holds.id, waitlist.holdId))
    .where(where)
    .orderBy(asc(waitlist.createdAt), asc(waitlist.id))
    .limit(500);

  const departureIds = [...new Set(rows.map((row) => row.departureId))];

  const line = departureIds.length
    ? await tx
        .select({ id: waitlist.id, departureId: waitlist.departureId })
        .from(waitlist)
        .where(
          and(inArray(waitlist.departureId, departureIds), inArray(waitlist.status, [...IN_LINE])),
        )
        .orderBy(asc(waitlist.createdAt), asc(waitlist.id))
    : [];

  const places = new Map<string, number>();
  const positions = new Map<string, number>();

  for (const entry of line) {
    const place = (places.get(entry.departureId) ?? 0) + 1;

    places.set(entry.departureId, place);
    positions.set(entry.id, place);
  }

  return rows.map(({ idempotencyKey, ...row }) => ({
    ...row,
    position: positions.get(row.id) ?? null,
    offerExpiresAt: row.status === 'offered' ? row.offerExpiresAt : null,
  }));
};

export const entryOf = async (tx: Tx, id: string) =>
  found((await entriesWhere(tx, eq(waitlist.id, id)))[0], 'No such waitlist entry');

/** A booking took an offer's held seats: the entry is converted. */
export const claimOffer = async (tx: Tx, holdId: string, bookingId: string) => {
  await tx
    .update(waitlist)
    .set({ status: 'converted', bookingId })
    .where(and(eq(waitlist.holdId, holdId), eq(waitlist.status, 'offered')));
};
