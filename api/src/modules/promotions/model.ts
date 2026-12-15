import type { FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, type SQL, and, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { promotions } from '#/db/schema/promotions.ts';
import { dayIn } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { found } from '../shared.ts';

/** Entered in any case and kept in capitals: letters, digits, - and _. */
export const PromoCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{2,39}$/, 'A code is 3 to 40 letters, digits, - or _');

/** Live takes bookings; the others say why a code takes none. */
export const PROMOTION_STATES = ['live', 'upcoming', 'expired', 'used_up', 'disabled'] as const;

const { orgId, ...columns } = getTableColumns(promotions);

/**
 * The bookings that carry the code and are not cancelled. Written out in full: a select from
 * promotions alone leaves its columns unqualified, which the subquery would read as the bookings'.
 */
const usesOf =
  sql<number>`(select count(*) from ${bookings} as used where used.promotion_id = ${promotions}.id and used.status <> 'cancelled')`.mapWith(
    Number,
  );

const stateAt = (today: string) =>
  sql<(typeof PROMOTION_STATES)[number]>`case
    when not ${promotions.active} then 'disabled'
    when ${promotions.validUntil} < ${today} then 'expired'
    when ${promotions.validFrom} > ${today} then 'upcoming'
    when ${promotions.usageLimit} is not null and ${usesOf} >= ${promotions.usageLimit} then 'used_up'
    else 'live' end`;

/** The fields the list's filter bar offers; the state is by the organisation's `today`. */
export const promotionFilter = (today: string) =>
  ({
    'subject.code': { type: 'text', expr: promotions.code },
    'subject.name': { type: 'text', expr: promotions.name },
    'subject.state': { type: 'select', expr: stateAt(today) },
    'subject.kind': { type: 'select', expr: promotions.kind },
    'subject.validFrom': { type: 'date', expr: promotions.validFrom, dateOnly: true },
    'subject.validUntil': { type: 'date', expr: promotions.validUntil, dateOnly: true },
    'subject.uses': { type: 'number', expr: usesOf },
    'subject.createdAt': { type: 'date', expr: promotions.createdAt },
    'subject.createdBy': { type: 'member', expr: promotions.createdBy },
  }) satisfies FilterFields;

export const PROMOTION_SORTABLE = ['code', 'validUntil', 'uses', 'createdAt'] as const;

export const PROMOTION_SORTS = {
  code: promotions.code,
  validUntil: promotions.validUntil,
  uses: usesOf,
  createdAt: promotions.createdAt,
} satisfies Record<(typeof PROMOTION_SORTABLE)[number], AnyColumn | SQL>;

export const Promotion = createSelectSchema(promotions)
  .omit({ orgId: true })
  .extend({
    uses: z.int(),
    state: z.enum(PROMOTION_STATES),
  });

export type PromotionRow = typeof promotions.$inferSelect;

/** The organisation's day now, by which a code's dates apply. */
export const todayOf = async (tx: Tx) => dayIn(await timezoneOf(tx));

/** The promotions' columns with their uses and state today. */
export const shownColumns = (today: string) => ({
  ...columns,
  uses: usesOf,
  state: stateAt(today),
});

export const loadPromotion = async (tx: Tx, id: string) =>
  found(
    (
      await tx
        .select(shownColumns(await todayOf(tx)))
        .from(promotions)
        .where(eq(promotions.id, id))
    )[0],
    'No such promo code',
  );

/** How many of the code's live bookings match `where`, leaving out the booking being priced. */
export const countUses = async (
  tx: Tx,
  promotionId: string,
  bookingId: string | null,
  where?: ReturnType<typeof eq>,
) => {
  const [row] = await tx
    .select({ uses: sql<number>`count(*)`.mapWith(Number) })
    .from(bookings)
    .where(
      and(
        eq(bookings.promotionId, promotionId),
        ne(bookings.status, 'cancelled'),
        bookingId ? ne(bookings.id, bookingId) : undefined,
        where,
      ),
    );

  return row?.uses ?? 0;
};
