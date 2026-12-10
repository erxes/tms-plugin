import { bookedProgramme, BookedProgramme } from './bookedProgramme.ts';
import { LanguageQuery } from './localize.ts';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import {
  bookingDetail,
  Changes,
  resolveBooker,
  updateBooking,
} from '#/modules/bookings/bookings.ts';
import { bookingForRetry, lockBookingRequest } from '#/modules/bookings/retry.ts';
import { createBooking } from '#/modules/bookings/create.ts';
import { cancelBooking, confirmBooking, Reason } from '#/modules/bookings/lifecycle.ts';
import { resolvePeople } from '#/modules/bookings/people.ts';
import { Id } from '#/modules/shared.ts';
import { assertStrongKey, reachBooking, reachHold } from './access.ts';
import { readerOf } from './caller.ts';
import { handedOver, holdRoutes } from './holds.ts';
import { MadeBooking, Order, orderOf, stored } from './order.ts';
import { callsCore, changes, fetches } from './orpc.ts';
import { PublicBooking, PublicDetail } from './shown.ts';

const createOne = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings',
    summary: 'Book a departure for a group; a matching retry returns the existing booking',
    tags: ['Bookings'],
  })
  .input(
    Order.extend({
      departureId: Id,
      holdId: Id.optional(),
      hold: z.boolean().default(true),
    }),
  )
  .output(MadeBooking)
  .handler(async ({ input, context }) => {
    const { member } = context;
    const holdId = input.holdId ?? null;

    assertStrongKey(context.caller, input.idempotencyKey);

    const request = orderOf(context, input);

    const existing = await withOrg(member.orgId, async (tx) => {
      await lockBookingRequest(tx, member.orgId, request);

      if (holdId) await reachHold(tx, context, holdId);

      const same = await bookingForRetry(tx, request, true);

      return same ? handedOver(tx, context, same, holdId) : undefined;
    });

    if (existing) return existing;

    const people = await resolvePeople(member.orgId, request.input, { fromChannel: true });

    return withOrg(member.orgId, async (tx) => {
      await lockBookingRequest(tx, member.orgId, request);

      if (holdId) await reachHold(tx, context, holdId);

      const booking = await createBooking(tx, member, request.input, people, undefined, request);

      return handedOver(tx, context, booking, holdId);
    });
  });

const getOne = fetches('bookings:read')
  .route({
    method: 'GET',
    path: '/bookings/{id}',
    summary:
      'A booking with its passengers and payments; a browser or app sees passengers without their documents',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id }))
  .output(PublicDetail)
  .handler(async ({ input, context }) => {
    await reachBooking(context.tx, context, input.id, 'read');

    return bookingDetail(context.tx, readerOf(context.caller, context.member), input.id);
  });

const itinerary = fetches('bookings:read')
  .route({
    method: 'GET',
    path: '/bookings/{id}/itinerary',
    summary: 'The itinerary and photo references of the version bought with this booking',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id }).extend(LanguageQuery.shape))
  .output(BookedProgramme)
  .handler(async ({ input, context }) => {
    await reachBooking(context.tx, context, input.id, 'read');

    return bookedProgramme(context.tx, input.id, input.language);
  });

const patchOne = callsCore('bookings:write')
  .route({
    method: 'PATCH',
    path: '/bookings/{id}',
    summary: "Change a booking's contact, reference or notes (the company's server only)",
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
  .handler(async ({ input, context }) => {
    const { member } = context;

    await withOrg(member.orgId, (tx) => reachBooking(tx, context, input.id, 'update'));

    const booker = await resolveBooker(member.orgId, input);

    return withOrg(member.orgId, async (tx) => {
      await reachBooking(tx, context, input.id, 'update');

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
  .handler(async ({ input, context }) => {
    const { status } = await reachBooking(context.tx, context, input.id, 'confirm');

    return status === 'confirmed'
      ? stored(context.tx, input.id)
      : confirmBooking(context.tx, context.member, input.id, { fromChannel: true });
  });

const cancelOne = changes('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/cancel',
    summary:
      'Cancel a booking and give its seats back (the company’s server only); answers with the refund its policy gives',
    tags: ['Bookings'],
  })
  .input(z.object({ id: Id, reason: Reason }))
  .output(PublicBooking.extend({ refundDue: z.int() }))
  .handler(async ({ input, context }) => {
    const { status } = await reachBooking(context.tx, context, input.id, 'cancel');

    if (status === 'cancelled') return { ...(await stored(context.tx, input.id)), refundDue: 0 };

    return cancelBooking(context.tx, context.member, input.id, input.reason);
  });

export const bookingRoutes = {
  holds: holdRoutes,
  bookings: {
    itinerary,
    create: createOne,
    get: getOne,
    update: patchOne,
    confirm: confirmOne,
    cancel: cancelOne,
  },
};
