import { enqueueJob } from '@erxes/plugin-sdk';
import { and, between, eq, inArray, lte, sql } from 'drizzle-orm';
import { NOTIFY_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { bookings, CANCELLABLE_STATUSES, paymentDues } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { remindersSent } from '#/db/schema/notifications.ts';
import { addDays, dayIn, hourIn } from '#/lib/days.ts';
import { inOrder } from '#/lib/sequence.ts';
import { seatCounts } from '../departures/capacity.ts';
import { timezoneOf } from '../settings/settings.ts';
import { AHEAD } from './messages.ts';
import { REMINDERS, type ReminderKey } from './notices.ts';
import { savedRules } from './queue.ts';

interface Due {
  entityId: string;
  departureId: string;
  startDate: string;
  /** What `reminders_sent` keys the notice on; the entity's id unless it is sent twice. */
  recordId?: string;
  facts?: Record<string, unknown>;
}

const SEND_HOURS = { from: 9, until: 20 };

const departuresBetween = (tx: Tx, from: string, to: string) =>
  tx
    .select({
      entityId: departures.id,
      departureId: departures.id,
      startDate: departures.startDate,
      minParticipants: departures.minParticipants,
    })
    .from(departures)
    .where(and(inArray(departures.status, AHEAD), between(departures.startDate, from, to)));

/**
 * Each payment of a booking not yet under way (pending, held or confirmed) that falls due within the window and is not covered yet, and
 * once more each one already past due: the booking's payments cover its rows oldest due first.
 */
const owing = async (tx: Tx, from: string, to: string): Promise<Due[]> => {
  const reached =
    sql<number>`sum(${paymentDues.amount}) over (partition by ${paymentDues.bookingId} order by ${paymentDues.dueDate}, ${paymentDues.createdAt}, ${paymentDues.id})`.mapWith(
      Number,
    );

  const rows = await tx
    .select({
      entityId: bookings.id,
      departureId: bookings.departureId,
      dueDate: paymentDues.dueDate,
      reached,
      paid: sql<number>`${bookings.paidAmount} - ${bookings.refundedAmount}`.mapWith(Number),
    })
    .from(paymentDues)
    .innerJoin(bookings, eq(bookings.id, paymentDues.bookingId))
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .where(
      and(
        inArray(bookings.status, CANCELLABLE_STATUSES),
        inArray(departures.status, AHEAD),
        lte(paymentDues.dueDate, to),
      ),
    );

  return rows
    .filter((row) => row.reached > row.paid)
    .map(({ entityId, departureId, dueDate }) => {
      const overdue = dueDate < from;

      return {
        entityId,
        departureId,
        startDate: dueDate,
        recordId: overdue ? `${entityId}:overdue` : entityId,
        facts: { dueDate, overdue },
      };
    });
};

const belowMinimum = async (tx: Tx, from: string, to: string) => {
  const rows = await departuresBetween(tx, from, to);

  const seats = await seatCounts(
    tx,
    rows.map((row) => row.entityId),
  );

  return rows.filter((row) => (seats.get(row.entityId)?.confirmed ?? 0) < row.minParticipants);
};

const FINDERS: Record<ReminderKey, (tx: Tx, from: string, to: string) => Promise<Due[]>> = {
  'tms.booking.balance_due': owing,
  'tms.departure.starting_soon': departuresBetween,
  'tms.departure.below_minimum': belowMinimum,
};

export const sendReminders = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const zone = await timezoneOf(tx);

    const hour = hourIn(zone);

    if (hour < SEND_HOURS.from || hour >= SEND_HOURS.until) return 0;

    const rules = await savedRules(tx);
    const today = dayIn(zone);
    let queued = 0;

    await inOrder(REMINDERS, async (notice) => {
      const rule = rules.find((row) => row.notice === notice);

      if (!rule?.days || !(rule.on || rule.travellerOn)) return;

      const due = await FINDERS[notice](tx, today, addDays(today, rule.days));

      await inOrder(due, async ({ entityId, departureId, startDate, recordId, facts }) => {
        const [fresh] = await tx
          .insert(remindersSent)
          .values({ orgId, notice, recordId: recordId ?? entityId, startDate })
          .onConflictDoNothing()
          .returning({ id: remindersSent.id });

        if (!fresh) return;

        const key = `${notice}:${recordId ?? entityId}:${startDate}`;

        await enqueueJob(tx, {
          orgId,
          name: NOTIFY_JOB,
          payload: {
            key,
            type: notice,
            entityId,
            payload: { departureId, ...facts },
            actorUserId: null,
          },
          dedupeKey: `${NOTIFY_JOB}:${key}`,
        });
        queued += 1;
      });
    });

    return queued;
  });
