import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { createBooking } from '#/modules/bookings/create.ts';
import {
  Hold,
  HoldInput,
  loadHold,
  placeHold,
  releaseHold,
  shown,
} from '#/modules/bookings/holds.ts';
import { confirmBooking } from '#/modules/bookings/lifecycle.ts';
import { resolvePeople } from '#/modules/bookings/people.ts';
import { scheduleOf } from '#/modules/bookings/schedule.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { type Asking, assertStrongKey, handOver, reachHold } from './access.ts';
import { issueKey } from '#/modules/bookings/guestKeys.ts';
import { keyed, MadeBooking, Order, orderOf, stored } from './order.ts';
import { callsCore, changes, fetches } from './orpc.ts';

const PublicHold = Hold.omit({ idempotencyKey: true, createdBy: true });

const createHold = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/capacity-holds',
    summary: 'Keep seats on a departure for a while',
    tags: ['Capacity holds'],
  })
  .input(HoldInput)
  .output(
    PublicHold.extend({
      accessKey: z.string().nullable().meta({
        description:
          'A browser’s or app’s key to this hold, sent back as X-Booking-Key; it opens the booking the hold becomes too. Null for a server.',
      }),
    }),
  )
  .handler(async ({ input, context: { tx, member, channelId, caller } }) => {
    assertStrongKey(caller, input.idempotencyKey);

    const hold = await placeHold(tx, member, {
      ...input,
      channelId,
      idempotencyKey: keyed(channelId, input.idempotencyKey),
    });

    const accessKey = caller.server
      ? null
      : await issueKey(tx, member.orgId, channelId, { holdId: hold.id });

    return { ...shown(hold), accessKey };
  });

const getHold = fetches('bookings:read')
  .route({
    method: 'GET',
    path: '/capacity-holds/{id}',
    summary: 'A hold, and whether it still keeps its seats',
    tags: ['Capacity holds'],
  })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(async ({ input, context }) => {
    await reachHold(context.tx, context, input.id);

    return shown(await loadHold(context.tx, input.id));
  });

const releaseHeld = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/capacity-holds/{id}/release',
    summary: 'Give the held seats back; releasing twice is harmless',
    tags: ['Capacity holds'],
  })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(async ({ input, context }) => {
    const { status } = await reachHold(context.tx, context, input.id);

    if (status === 'confirmed') throw conflict('This hold became a booking: cancel the booking');

    return shown(await releaseHold(context.tx, context.member, input.id));
  });

const takenBy = async (tx: Tx, holdId: string) => {
  const [taken] = await tx
    .select({ id: bookings.id, status: bookings.status })
    .from(bookings)
    .where(eq(bookings.holdId, holdId));

  return taken;
};

/** The booking as handed over (`handOver`), read again so it shows its owner. */
export const handedOver = async (
  tx: Tx,
  asking: Asking,
  booking: { id: string; ownerCustomerId: string | null },
  holdId: string | null,
) => {
  const accessKey = await handOver(tx, asking, booking, holdId);
  const made = await stored(tx, booking.id);

  return { ...made, schedule: await scheduleOf(tx, made), accessKey };
};

const confirmHold = callsCore('bookings:write', 'bookings:confirm')
  .route({
    method: 'POST',
    path: '/capacity-holds/{id}/confirm',
    summary: 'Turn held seats into a confirmed booking for the passengers given',
    tags: ['Capacity holds'],
  })
  .input(Order.extend({ id: Id }))
  .output(MadeBooking)
  .handler(async ({ input: { id, ...order }, context }) => {
    const { member, channelId, customer } = context;

    assertStrongKey(context.caller, order.idempotencyKey);

    const before = await withOrg(member.orgId, async (tx) => {
      await reachHold(tx, context, id);

      const hold = await loadHold(tx, id);
      const taken = await takenBy(tx, hold.id);

      const booking =
        taken &&
        (taken.status === 'confirmed'
          ? await stored(tx, taken.id)
          : await confirmBooking(tx, member, taken.id, { fromChannel: true }));

      return {
        booking: booking && (await handedOver(tx, context, booking, id)),
        departureId: hold.departureId,
      };
    });

    if (before.booking) return before.booking;

    const wanted = orderOf(channelId, customer, {
      ...order,
      departureId: before.departureId,
      holdId: id,
    });

    const people = await resolvePeople(member.orgId, wanted, { fromChannel: true });

    return withOrg(member.orgId, async (tx) => {
      await reachHold(tx, context, id);

      // A retry that raced this one may have made and confirmed the booking meanwhile: the
      // departure lock in createBooking orders them, and its idempotency key answers it.
      const booked = (await takenBy(tx, id)) ?? (await createBooking(tx, member, wanted, people));

      const booking =
        booked.status === 'confirmed'
          ? await stored(tx, booked.id)
          : await confirmBooking(tx, member, booked.id, { fromChannel: true });

      return handedOver(tx, context, booking, id);
    });
  });

export const holdRoutes = {
  create: createHold,
  get: getHold,
  release: releaseHeld,
  confirm: confirmHold,
};
