import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { inOrder } from '#/lib/sequence.ts';
import { writes } from '#/orpc.ts';
import { Ids } from '../shared.ts';
import { Cancelled, cancelBooking, Reason } from './lifecycle.ts';

/** Cancels several bookings with one reason, each at its own policy refund. */
const cancelMany = writes(PERMISSIONS.bookingCancel)
  .route({
    summary:
      'Cancel several bookings with one reason; each frees its seats and gets its policy refund share',
  })
  .input(z.object({ ids: Ids, reason: Reason }))
  .output(z.array(Cancelled))
  .handler(async ({ input, context: { tx, member } }) => {
    const cancelled: z.infer<typeof Cancelled>[] = [];

    await inOrder(input.ids, async (id) => {
      cancelled.push(await cancelBooking(tx, member, id, input.reason));
    });

    return cancelled;
  });

export const bookingBulk = { cancelMany };
