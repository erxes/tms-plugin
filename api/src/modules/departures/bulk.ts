import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { inOrder } from '#/lib/sequence.ts';
import { writes } from '#/orpc.ts';
import { Reason } from '../bookings/lifecycle.ts';
import { Ids } from '../shared.ts';
import { Departure } from './departures.ts';
import { CancelledDeparture, cancelDeparture, closeDeparture } from './lifecycle.ts';

/** Closes sales on several open departures at once; one that isn't open stops them all. */
const closeMany = writes(PERMISSIONS.departureManage)
  .route({ summary: 'Stop new sales on several open departures in one go' })
  .input(z.object({ ids: Ids }))
  .output(z.array(Departure))
  .handler(async ({ input, context: { tx } }) => {
    const closed: z.infer<typeof Departure>[] = [];

    await inOrder(input.ids, async (id) => {
      closed.push(await closeDeparture(tx, id));
    });

    return closed;
  });

/** Cancels several departures with one reason, each as `cancel` does. */
const cancelMany = writes(PERMISSIONS.departureCancel)
  .route({
    summary:
      'Cancel several departures with one reason; each cancels its live bookings at a full refund',
  })
  .input(z.object({ ids: Ids, reason: Reason }))
  .output(z.array(CancelledDeparture))
  .handler(async ({ input, context: { tx, member } }) => {
    const cancelled: z.infer<typeof CancelledDeparture>[] = [];

    await inOrder(input.ids, async (id) => {
      cancelled.push(await cancelDeparture(tx, member, id, input.reason));
    });

    return cancelled;
  });

export const departureBulk = { closeMany, cancelMany };
