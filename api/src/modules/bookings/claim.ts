import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { logger } from '#/logger.ts';
import { conflict, found } from '../shared.ts';

const STALE = sql`now() - interval '1 minute'`;

const RENEW_MS = 15_000;

const NOW = sql`date_trunc('milliseconds', clock_timestamp())`;

const restamp = async (orgId: string, bookingId: string, from: Date | null) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .update(bookings)
      .set({ payingSince: NOW, updatedAt: sql`${bookings.updatedAt}` })
      .where(
        and(
          eq(bookings.id, bookingId),
          from
            ? eq(bookings.payingSince, from)
            : or(isNull(bookings.payingSince), lt(bookings.payingSince, STALE)),
        ),
      )
      .returning({ at: bookings.payingSince }),
  );

  return row?.at ?? null;
};

export const whilePaying = async <T>(
  orgId: string,
  bookingId: string,
  work: () => Promise<T>,
): Promise<T> => {
  let held = await restamp(orgId, bookingId, null);

  if (!held) {
    found(
      (
        await withOrg(orgId, (tx) =>
          tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, bookingId)),
        )
      )[0],
      'No such booking',
    );

    throw conflict(
      'A payment for this booking is being prepared: try again in a moment',
      {},
      {
        busy: true,
      },
    );
  }

  let renewing = Promise.resolve();

  const renew = setInterval(() => {
    renewing = (async (previous: Promise<void>) => {
      await previous;

      if (!held) return;

      try {
        held = await restamp(orgId, bookingId, held);
      } catch (error) {
        logger.warn({ err: error, orgId, bookingId }, 'payment claim not renewed');
      }
    })(renewing);
  }, RENEW_MS);

  try {
    return await work();
  } finally {
    clearInterval(renew);
    await renewing;

    const at = held;

    await withOrg(orgId, (tx) =>
      tx
        .update(bookings)
        .set({ payingSince: null, updatedAt: sql`${bookings.updatedAt}` })
        .where(and(eq(bookings.id, bookingId), at ? eq(bookings.payingSince, at) : sql`false`)),
    );
  }
};
