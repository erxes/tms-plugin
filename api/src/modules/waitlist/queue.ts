import { enqueueJob } from '@erxes/plugin-sdk';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { WAITLIST_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import type { EventType } from '#/timelines.ts';

/** The events after which a departure may have seats again, or an offer's hold went. */
const SEATS_FREED: readonly EventType[] = [
  'tms.booking.cancelled',
  'tms.booking.moved',
  'tms.booking.passenger_removed',
  'tms.hold.released',
  'tms.departure.capacity_changed',
  'tms.departure.updated',
];

const Freed = z.object({
  departureId: z.string().optional(),
  fromDepartureId: z.string().optional(),
});

/** Queues the waitlist job for the departure an event freed seats on, when it has a line. */
export const queueWaitlist = async (
  tx: Tx,
  event: { orgId: string; type: EventType; entityId: string; payload: Record<string, unknown> },
) => {
  if (!SEATS_FREED.includes(event.type)) return;

  const facts = Freed.parse(event.payload);
  const departureId = facts.fromDepartureId ?? facts.departureId ?? event.entityId;

  const [inLine] = await tx
    .select({ id: waitlist.id })
    .from(waitlist)
    .where(
      and(eq(waitlist.departureId, departureId), inArray(waitlist.status, ['waiting', 'offered'])),
    )
    .limit(1);

  if (!inLine) return;

  await enqueueJob(tx, { orgId: event.orgId, name: WAITLIST_JOB, payload: { departureId } });
};
