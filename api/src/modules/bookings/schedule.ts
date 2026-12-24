import { asc, eq, lt, sql, sum as sqlSum } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { db, type Tx } from '#/db/client.ts';
import type { BOOKING_STATUSES, PAYMENT_DUE_KINDS } from '#/db/schema/bookings.ts';
import { bookings, paymentDues } from '#/db/schema/bookings.ts';
import { channels, tours } from '#/db/schema/catalog.ts';
import { settings } from '#/db/schema/settings.ts';
import { NO_DEPOSIT, type PaymentTerms } from '#/db/table.ts';
import { addDays, dayIn, daysBetween } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';

type Kind = (typeof PAYMENT_DUE_KINDS)[number];

export interface Due {
  kind: Kind;
  dueDate: string;
  amount: number;
}

/** `cancelled`: the booking was cancelled before this row was paid, so nobody owes it. */
export const PAYMENT_DUE_STATUSES = ['paid', 'due', 'overdue', 'cancelled'] as const;

export const PaymentDue = createSelectSchema(paymentDues)
  .pick({ id: true, kind: true, dueDate: true, amount: true })
  .extend({
    label: z.string(),
    currency: z.string(),
    paidAmount: z.int(),
    status: z.enum(PAYMENT_DUE_STATUSES),
  });

export type PaymentDue = z.infer<typeof PaymentDue>;

/** A row of a schedule not made yet, as a quote shows it. */
export const PlannedDue = PaymentDue.pick({ kind: true, dueDate: true, amount: true, label: true });

/** The terms a booking is paid on: its channel's own, else its tour's, else the organisation's. */
export const termsFor = async (
  tx: Tx,
  { tourId, channelId }: { tourId: string; channelId: string | null },
): Promise<PaymentTerms> => {
  const [channel] = channelId
    ? await tx
        .select({ terms: channels.paymentTerms })
        .from(channels)
        .where(eq(channels.id, channelId))
    : [];

  const [tour] = await tx
    .select({ terms: tours.paymentTerms })
    .from(tours)
    .where(eq(tours.id, tourId));

  const [org] = await tx.select({ terms: settings.paymentTerms }).from(settings);

  return channel?.terms ?? tour?.terms ?? org?.terms ?? NO_DEPOSIT;
};

interface Plan {
  total: number;
  passengers: number;
  bookedOn: string;
  startDate: string;
}

/**
 * The deposit at booking, `installments` evenly spaced in between, and the rest as the balance
 * `balanceDaysBefore` the departure. Booked on or after that day: all of it is due at once. Rows
 * that would be zero are left out; the rows always sum to the total.
 */
export const planDues = (terms: PaymentTerms, plan: Plan): Due[] => {
  const balanceDate = addDays(plan.startDate, -terms.balanceDaysBefore);

  if (plan.total <= 0) return [];

  if (plan.bookedOn >= balanceDate) {
    return [{ kind: 'balance', dueDate: plan.bookedOn, amount: plan.total }];
  }

  const deposit = Math.min(
    plan.total,
    terms.depositKind === 'percent'
      ? Math.round((plan.total * terms.deposit) / 100)
      : terms.deposit * plan.passengers,
  );

  const span = daysBetween(plan.bookedOn, balanceDate);
  const count = Math.min(terms.installments, span - 1);
  const rest = plan.total - deposit;
  const share = count > 0 ? Math.floor(rest / (count + 1)) : 0;

  const installments = Array.from({ length: count }, (_, index) => ({
    kind: 'installment' as const,
    dueDate: addDays(plan.bookedOn, Math.floor((span * (index + 1)) / (count + 1))),
    amount: share,
  }));

  return [
    { kind: 'deposit' as const, dueDate: plan.bookedOn, amount: deposit },
    ...installments,
    { kind: 'balance' as const, dueDate: balanceDate, amount: rest - share * count },
  ].filter((row) => row.amount > 0);
};

/**
 * What the booking's payments cover, oldest due first. The paid state is never stored: it follows
 * from the booking's net paid amount.
 */
export const covered = <T extends Due>(rows: T[], paid: number, today: string) => {
  let left = paid;

  return rows.map((row) => {
    const paidAmount = Math.max(0, Math.min(row.amount, left));

    left -= paidAmount;

    const status: (typeof PAYMENT_DUE_STATUSES)[number] =
      paidAmount === row.amount ? 'paid' : row.dueDate < today ? 'overdue' : 'due';

    return { ...row, paidAmount, status };
  });
};

/** `Installment 2`: the row's name in English; the UI names it from `kind` in its own language. */
const labelled = <T extends Due>(rows: T[]) =>
  rows.map((row, index) => ({
    ...row,
    label:
      row.kind === 'installment'
        ? `Installment ${rows.slice(0, index + 1).filter((each) => each.kind === row.kind).length}`
        : row.kind === 'deposit'
          ? 'Deposit'
          : 'Balance',
  }));

export const duesOf = (tx: Tx, bookingId: string) =>
  tx
    .select({
      id: paymentDues.id,
      kind: paymentDues.kind,
      dueDate: paymentDues.dueDate,
      amount: paymentDues.amount,
    })
    .from(paymentDues)
    .where(eq(paymentDues.bookingId, bookingId))
    .orderBy(asc(paymentDues.dueDate), asc(paymentDues.createdAt), asc(paymentDues.id));

interface Paying {
  id: string;
  status: (typeof BOOKING_STATUSES)[number];
  currency: string;
  paidAmount: number;
  refundedAmount: number;
  createdAt: Date;
}

/** Sum each booking's instalments once, up to yesterday in the organisation's time zone. */
export const pastDues = db
  .select({
    bookingId: paymentDues.bookingId,
    amount: sqlSum(paymentDues.amount).as('past_due_total'),
  })
  .from(paymentDues)
  .where(
    lt(
      paymentDues.dueDate,
      sql`(select (now() at time zone ${settings.timezone})::date from ${settings})`,
    ),
  )
  .groupBy(paymentDues.bookingId)
  .as('past_dues');

/** Apply net payments once to the full amount due. A cancelled booking owes nothing. */
export const overdueAmount = sql<number>`case when ${bookings.status} = 'cancelled' then 0
  else greatest(0, coalesce(${pastDues.amount}, 0) - ${bookings.paidAmount} + ${bookings.refundedAmount}) end`.mapWith(
  Number,
);

/** The booking's schedule, each row with what its payments cover. */
export const scheduleOf = async (tx: Tx, booking: Paying): Promise<PaymentDue[]> => {
  const zone = await timezoneOf(tx);
  const rows = await duesOf(tx, booking.id);

  return labelled(
    covered(rows, booking.paidAmount - booking.refundedAmount, dayIn(zone)).map((row) => ({
      ...row,
      status:
        booking.status === 'cancelled' && row.status !== 'paid'
          ? ('cancelled' as const)
          : row.status,
      currency: booking.currency,
    })),
  );
};

/** What falls due on the day the booking was made: its deposit, or all of it inside the window. */
export const dueAtBooking = async (tx: Tx, booking: Paying) => {
  const bookedOn = dayIn(await timezoneOf(tx), booking.createdAt);

  return (await duesOf(tx, booking.id))
    .filter((row) => row.dueDate <= bookedOn)
    .reduce((sum, row) => sum + row.amount, 0);
};

/** What the booking's payments leave unpaid of the rows due by `day`. */
export const owedBy = async (tx: Tx, booking: { id: string; paid: number }, day: string) =>
  (await duesOf(tx, booking.id))
    .filter((row) => row.dueDate <= day)
    .reduce((sum, row) => sum + row.amount, -booking.paid);

/** Rows paid in full while the total still covers them, as they were. */
const keptOf = (rows: Due[], paid: number, total: number) => {
  let sum = 0;

  return rows.filter((row) => {
    if (sum + row.amount > Math.min(paid, total)) return false;

    sum += row.amount;

    return true;
  });
};

/** The schedule a booking made today would get: what a quote shows before anything is kept. */
export const plannedToday = async (
  tx: Tx,
  sale: { tourId: string; channelId: string | null },
  plan: { total: number; passengers: number; startDate: string },
) =>
  labelled(planDues(await termsFor(tx, sale), { ...plan, bookedOn: dayIn(await timezoneOf(tx)) }));

export const replaceDues = async (tx: Tx, orgId: string, bookingId: string, rows: Due[]) => {
  await tx.delete(paymentDues).where(eq(paymentDues.bookingId, bookingId));

  if (rows.length) {
    await tx.insert(paymentDues).values(rows.map((row) => ({ ...row, orgId, bookingId })));
  }
};

/**
 * Plans the booking's schedule from its terms. Rows already paid in full stay; the rest of the
 * total takes the fresh plan's later rows, so an edited unpaid row is planned again.
 */
export const planPayments = async (
  tx: Tx,
  bookingId: string,
  { startDate, passengers }: { startDate: string; passengers: number },
) => {
  const [booking] = await tx
    .select({
      orgId: bookings.orgId,
      tourId: bookings.tourId,
      channelId: bookings.channelId,
      total: bookings.totalAmount,
      paid: bookings.paidAmount,
      refunded: bookings.refundedAmount,
      createdAt: bookings.createdAt,
    })
    .from(bookings)
    .where(eq(bookings.id, bookingId));

  if (!booking) return;

  const kept = keptOf(
    await duesOf(tx, bookingId),
    booking.paid - booking.refunded,
    booking.total,
  ).map(({ kind, dueDate, amount }) => ({ kind, dueDate, amount }));

  const fresh = planDues(await termsFor(tx, booking), {
    total: booking.total,
    passengers,
    bookedOn: dayIn(await timezoneOf(tx), booking.createdAt),
    startDate,
  });

  const keptSum = kept.reduce((sum, row) => sum + row.amount, 0);
  let reached = 0;

  const later = fresh.flatMap((row) => {
    const from = Math.max(reached, keptSum);

    reached += row.amount;

    return reached > from ? [{ ...row, amount: reached - from }] : [];
  });

  await replaceDues(tx, booking.orgId, bookingId, [...kept, ...later]);
};
