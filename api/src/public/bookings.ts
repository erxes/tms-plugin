import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import {
  bookingDetail,
  Changes,
  resolveBooker,
  updateBooking,
} from '#/modules/bookings/bookings.ts';
import {
  CreateInput,
  createBooking,
  repeatedBooking,
  resolvePeople,
} from '#/modules/bookings/create.ts';
import {
  Hold,
  HoldInput,
  IdempotencyKey,
  loadHold,
  placeHold,
  releaseHold,
  shown,
} from '#/modules/bookings/holds.ts';
import { cancelBooking, confirmBooking, Reason } from '#/modules/bookings/lifecycle.ts';
import { bookingColumns, PassengerInput } from '#/modules/bookings/model.ts';
import { PaymentDue, scheduleOf } from '#/modules/bookings/schedule.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { callsCore, changes, fetches } from './orpc.ts';
import { PublicBooking, PublicDetail } from './shown.ts';

const PublicHold = Hold.omit({ idempotencyKey: true, createdBy: true });

export const keyed = (channelId: string, key: string | undefined) =>
  key === undefined ? undefined : `${channelId}:${key}`;

const Order = CreateInput.pick({
  contactName: true,
  contactEmail: true,
  contactPhone: true,
  externalReference: true,
  notes: true,
  addons: true,
}).extend({
  passengers: z.array(PassengerInput).min(1).max(500),
  idempotencyKey: IdempotencyKey.optional(),
});

const ownHold = async (tx: Tx, channelId: string, id: string) => {
  const [hold] = await tx
    .select({ channelId: holds.channelId })
    .from(holds)
    .where(eq(holds.id, id));

  if (hold?.channelId !== channelId) throw new ORPCError('NOT_FOUND', { message: 'No such hold' });

  return loadHold(tx, id);
};

export const ownBooking = async (tx: Tx, channelId: string, id: string) => {
  const [booking] = await tx
    .select({ channelId: bookings.channelId, status: bookings.status })
    .from(bookings)
    .where(eq(bookings.id, id));

  if (booking?.channelId !== channelId) {
    throw new ORPCError('NOT_FOUND', { message: 'No such booking' });
  }

  return booking;
};

const stored = async (tx: Tx, id: string) => {
  const [row] = await tx.select(bookingColumns).from(bookings).where(eq(bookings.id, id));

  if (!row) throw new ORPCError('NOT_FOUND', { message: 'No such booking' });

  return row;
};

/** A booking with its payment schedule, as a new booking is answered. */
const scheduled = async <T extends Parameters<typeof scheduleOf>[1]>(tx: Tx, booking: T) => ({
  ...booking,
  schedule: await scheduleOf(tx, booking),
});

const createHold = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/capacity-holds',
    summary: 'Keep seats on a departure for a while',
    tags: ['Capacity holds'],
  })
  .input(HoldInput)
  .output(PublicHold)
  .handler(async ({ input, context: { tx, member, channelId } }) =>
    shown(
      await placeHold(tx, member, {
        ...input,
        channelId,
        idempotencyKey: keyed(channelId, input.idempotencyKey),
      }),
    ),
  );

const getHold = fetches('bookings:read')
  .route({
    method: 'GET',
    path: '/capacity-holds/{id}',
    summary: 'A hold, and whether it still keeps its seats',
    tags: ['Capacity holds'],
  })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(async ({ input, context: { tx, channelId } }) =>
    shown(await ownHold(tx, channelId, input.id)),
  );

const releaseHeld = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/capacity-holds/{id}/release',
    summary: 'Give the held seats back; releasing twice is harmless',
    tags: ['Capacity holds'],
  })
  .input(z.object({ id: Id }))
  .output(PublicHold)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const hold = await ownHold(tx, channelId, input.id);

    if (hold.status === 'confirmed') {
      throw conflict('This hold became a booking: cancel the booking');
    }

    return shown(await releaseHold(tx, member, hold.id));
  });

const orderOf = (
  channelId: string,
  customer: CustomerSignIn | null,
  order: z.infer<typeof Order> & { departureId: string; holdId?: string; hold?: boolean },
) =>
  CreateInput.parse({
    ...order,
    customerId: customer?.customerId ?? null,
    channelId,
    idempotencyKey: keyed(channelId, order.idempotencyKey),
  });

const takenBy = async (tx: Tx, holdId: string) => {
  const [taken] = await tx
    .select({ id: bookings.id, status: bookings.status })
    .from(bookings)
    .where(eq(bookings.holdId, holdId));

  return taken;
};

const confirmHold = callsCore('bookings:write', 'bookings:confirm')
  .route({
    method: 'POST',
    path: '/capacity-holds/{id}/confirm',
    summary: 'Turn held seats into a confirmed booking for the passengers given',
    tags: ['Capacity holds'],
  })
  .input(Order.extend({ id: Id }))
  .output(PublicBooking)
  .handler(async ({ input: { id, ...order }, context: { member, channelId, customer } }) => {
    const before = await withOrg(member.orgId, async (tx) => {
      const hold = await ownHold(tx, channelId, id);
      const taken = await takenBy(tx, hold.id);

      const booking =
        taken &&
        (taken.status === 'confirmed'
          ? await stored(tx, taken.id)
          : await confirmBooking(tx, member, taken.id, { fromChannel: true }));

      return { booking, departureId: hold.departureId };
    });

    if (before.booking) return before.booking;

    const input = orderOf(channelId, customer, {
      ...order,
      departureId: before.departureId,
      holdId: id,
    });

    const people = await resolvePeople(member.orgId, input);

    return withOrg(member.orgId, async (tx) => {
      const taken = await takenBy(tx, id);

      if (taken?.status === 'confirmed') return stored(tx, taken.id);

      const booking = taken ?? (await createBooking(tx, member, input, people));

      return confirmBooking(tx, member, booking.id, { fromChannel: true });
    });
  });

const createOne = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings',
    summary: 'Book a departure for a group; the same idempotencyKey returns the first booking',
    tags: ['Bookings'],
  })
  .input(
    Order.extend({
      departureId: Id,
      holdId: Id.optional(),
      hold: z.boolean().default(true),
    }),
  )
  .output(PublicBooking.extend({ schedule: z.array(PaymentDue) }))
  .handler(async ({ input, context: { member, channelId, customer } }) => {
    const order = orderOf(channelId, customer, input);
    const same = await repeatedBooking(member.orgId, order.idempotencyKey);

    if (same) return withOrg(member.orgId, (tx) => scheduled(tx, same));

    const people = await resolvePeople(member.orgId, order);

    return withOrg(member.orgId, async (tx) =>
      scheduled(tx, await createBooking(tx, member, order, people)),
    );
  });

const getOne = fetches('bookings:read')
  .route({
    method: 'GET',
    path: '/bookings/{id}',
    summary: 'A booking with its passengers and payments',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id }))
  .output(PublicDetail)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    await ownBooking(tx, channelId, input.id);

    return bookingDetail(tx, member, input.id);
  });

const patchOne = callsCore('bookings:write')
  .route({
    method: 'PATCH',
    path: '/bookings/{id}',
    summary: "Change a booking's contact, reference or notes",
    tags: ['Bookings'],
  })
  .input(
    Changes.pick({
      id: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      externalReference: true,
      notes: true,
    }),
  )
  .output(PublicBooking)
  .handler(async ({ input, context: { member, channelId } }) => {
    await withOrg(member.orgId, (tx) => ownBooking(tx, channelId, input.id));

    const booker = await resolveBooker(member.orgId, input);

    return withOrg(member.orgId, async (tx) => {
      await ownBooking(tx, channelId, input.id);

      return updateBooking(tx, member, input, booker);
    });
  });

const confirmOne = changes('bookings:confirm')
  .route({
    method: 'POST',
    path: '/bookings/{id}/confirm',
    summary: 'Confirm a booking: its held seats become its own; confirming twice is harmless',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id }))
  .output(PublicBooking)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const { status } = await ownBooking(tx, channelId, input.id);

    return status === 'confirmed'
      ? stored(tx, input.id)
      : confirmBooking(tx, member, input.id, { fromChannel: true });
  });

const cancelOne = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/cancel',
    summary: 'Cancel a booking and give its seats back; answers with the refund its policy gives',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id, reason: Reason }))
  .output(PublicBooking.extend({ refundDue: z.int() }))
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const { status } = await ownBooking(tx, channelId, input.id);

    if (status === 'cancelled') return { ...(await stored(tx, input.id)), refundDue: 0 };

    return cancelBooking(tx, member, input.id, input.reason);
  });

export const bookingRoutes = {
  holds: { create: createHold, get: getHold, release: releaseHeld, confirm: confirmHold },
  bookings: {
    create: createOne,
    get: getOne,
    update: patchOne,
    confirm: confirmOne,
    cancel: cancelOne,
  },
};
