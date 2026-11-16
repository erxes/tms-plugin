import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { conflict } from '../shared.ts';

const STALE = sql`now() - interval '1 minute'`;

export const whilePaying = async <T>(
  orgId: string,
  bookingId: string,
  work: () => Promise<T>,
): Promise<T> => {
  const [claim] = await withOrg(orgId, (tx) =>
    tx
      .update(bookings)
      .set({ payingSince: sql`date_trunc('milliseconds', clock_timestamp())` })
      .where(
        and(
          eq(bookings.id, bookingId),
          or(isNull(bookings.payingSince), lt(bookings.payingSince, STALE)),
        ),
      )
      .returning({ at: bookings.payingSince }),
  );

  if (!claim?.at) {
    throw conflict('A payment for this booking is being prepared: try again in a moment', {
      busy: true,
    });
  }

  const at = claim.at;

  try {
    return await work();
  } finally {
    await withOrg(orgId, (tx) =>
      tx
        .update(bookings)
        .set({ payingSince: null })
        .where(and(eq(bookings.id, bookingId), eq(bookings.payingSince, at))),
    );
  }
};
