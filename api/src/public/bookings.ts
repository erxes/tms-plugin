import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { bookingDetail, Changes, Detail, updateBooking } from '#/modules/bookings/bookings.ts';
import { CreateInput, createBooking } from '#/modules/bookings/create.ts';
import {
  Hold,
  IdempotencyKey,
  loadHold,
  placeHold,
  releaseHold,
  shown,
} from '#/modules/bookings/holds.ts';
import { cancelBooking, Cancelled, confirmBooking, Reason } from '#/modules/bookings/lifecycle.ts';
import { Booking, PassengerInput } from '#/modules/bookings/model.ts';
import { conflict, Id } from '#/modules/shared.ts';
import { changes, fetches } from './orpc.ts';

const PublicHold = Hold.omit({ idempotencyKey: true, createdBy: true });

const keyed = (channelId: string, key: string | undefined) =>
  key === undefined ? undefined : `${channelId}:${key}`;

const Order = CreateInput.pick({
  customerId: true,
  contactName: true,
  contactEmail: true,
  contactPhone: true,
  externalReference: true,
  notes: true,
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

const ownBooking = async (tx: Tx, channelId: string, id: string) => {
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
  const [row] = await tx.select().from(bookings).where(eq(bookings.id, id));

  if (!row) throw new ORPCError('NOT_FOUND', { message: 'No such booking' });

  return row;
};

const createHold = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/capacity-holds',
    summary: 'Keep seats on a departure for a while',
    tags: ['Capacity holds'],
  })
  .input(
    z.object({
      departureId: Id,
      seats: z.int().min(1).max(1000),
      minutes: z
        .int()
        .min(1)
        .max(60 * 24 * 14)
        .optional(),
      idempotencyKey: IdempotencyKey.optional(),
    }),
  )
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

const book = async (
  tx: Tx,
  member: Parameters<typeof createBooking>[1],
  channelId: string,
  order: z.infer<typeof Order> & { departureId: string; holdId?: string; hold?: boolean },
) =>
  createBooking(
    tx,
    member,
    CreateInput.parse({
      ...order,
      channelId,
      idempotencyKey: keyed(channelId, order.idempotencyKey),
    }),
  );

const confirmHold = changes('bookings:write', 'bookings:confirm')
  .route({
    method: 'POST',
    path: '/capacity-holds/{id}/confirm',
    summary: 'Turn held seats into a confirmed booking for the passengers given',
    tags: ['Capacity holds'],
  })
  .input(Order.extend({ id: Id }))
  .output(Booking)
  .handler(async ({ input: { id, ...order }, context: { tx, member, channelId } }) => {
    const hold = await ownHold(tx, channelId, id);

    const [taken] = await tx
      .select({ id: bookings.id, status: bookings.status })
      .from(bookings)
      .where(eq(bookings.holdId, hold.id));

    if (taken?.status === 'confirmed') return stored(tx, taken.id);

    const booking =
      taken ??
      (await book(tx, member, channelId, { ...order, departureId: hold.departureId, holdId: id }));

    return confirmBooking(tx, member, booking.id);
  });

const createOne = changes('bookings:write')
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
  .output(Booking)
  .handler(async ({ input, context: { tx, member, channelId } }) =>
    book(tx, member, channelId, input),
  );

const getOne = fetches('bookings:read')
  .route({
    method: 'GET',
    path: '/bookings/{id}',
    summary: 'A booking with its passengers and payments',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id }))
  .output(Detail)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    await ownBooking(tx, channelId, input.id);

    return bookingDetail(tx, member, input.id);
  });

const patchOne = changes('bookings:write')
  .route({
    method: 'PATCH',
    path: '/bookings/{id}',
    summary: "Change a booking's contact, reference or notes",
    tags: ['Bookings'],
  })
  .input(
    Changes.pick({
      id: true,
      customerId: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      externalReference: true,
      notes: true,
    }),
  )
  .output(Booking)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    await ownBooking(tx, channelId, input.id);

    return updateBooking(tx, member, input);
  });

const confirmOne = changes('bookings:confirm')
  .route({
    method: 'POST',
    path: '/bookings/{id}/confirm',
    summary: 'Confirm a booking: its held seats become its own; confirming twice is harmless',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id }))
  .output(Booking)
  .handler(async ({ input, context: { tx, member, channelId } }) => {
    const { status } = await ownBooking(tx, channelId, input.id);

    return status === 'confirmed' ? stored(tx, input.id) : confirmBooking(tx, member, input.id);
  });

const cancelOne = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/cancel',
    summary: 'Cancel a booking and give its seats back; answers with the refund its policy gives',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id, reason: Reason }))
  .output(Cancelled)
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
