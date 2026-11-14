import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { BOOKING_CHANNELS } from '#/db/schema/catalog.ts';
import { bookings, passengers } from '#/db/schema/bookings.ts';
import { writes } from '#/orpc.ts';
import { assertOnSale, type DepartureRow, lockDeparture } from '../departures/capacity.ts';
import { assertChannelSells } from '../distribution/allocation.ts';
import { quote } from '../pricing/quote.ts';
import { nextBookingNumber, settingsOf } from '../settings/settings.ts';
import { conflict, found, Id, Money, Percent, Short, Text } from '../shared.ts';
import { loadTour } from '../tours/tours.ts';
import { IdempotencyKey, isLive, loadHold, placeHold, resizeHold } from './holds.ts';
import { assertPersonalAllowed, Booking, bookingColumns, PassengerInput } from './model.ts';

export const CreateInput = z.object({
  departureId: Id,
  /** The core customer who books and pays. */
  customerId: Id.nullable().default(null),
  contactName: Short.default(''),
  contactEmail: z.union([z.email(), z.literal('')]).default(''),
  contactPhone: Short.default(''),
  channel: z.enum(BOOKING_CHANNELS).default('direct'),
  channelId: Id.nullable().default(null),
  agentName: Short.default(''),
  commissionPercent: Percent.optional(),
  discount: Money.default(0),
  depositAmount: Money.default(0),
  passengers: z.array(PassengerInput).min(1).max(500),
  /** Seats already held (by a cart in another plugin): the booking takes them over. */
  holdId: Id.optional(),
  /** Hold seats while the booking waits for confirmation. Without it, nothing is kept. */
  hold: z.boolean().default(true),
  externalReference: Short.nullable().default(null),
  notes: Text.default(''),
  /** A retried request with the same key returns the first booking. */
  idempotencyKey: IdempotencyKey.optional(),
});

type CreateInput = z.infer<typeof CreateInput>;

/** The hold the booking keeps its seats in, if any. */
const holdFor = async (
  tx: Tx,
  member: PluginMember,
  departure: DepartureRow,
  input: CreateInput,
) => {
  const seats = input.passengers.length;

  if (input.holdId) {
    const hold = await loadHold(tx, input.holdId);

    const [taken] = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(eq(bookings.holdId, hold.id));

    if (
      hold.departureId !== departure.id ||
      hold.channelId !== input.channelId ||
      !isLive(hold) ||
      taken
    ) {
      throw conflict('That hold has expired, was released or belongs to another booking');
    }

    if (seats !== hold.seats) await resizeHold(tx, hold, seats);

    return hold.id;
  }

  if (!input.hold) {
    assertOnSale(departure);

    return null;
  }

  return (
    await placeHold(tx, member, { departureId: departure.id, seats, channelId: input.channelId })
  ).id;
};

export const createBooking = async (tx: Tx, member: PluginMember, input: CreateInput) => {
  const departure = await lockDeparture(tx, input.departureId);

  if (input.idempotencyKey) {
    const [same] = await tx
      .select(bookingColumns)
      .from(bookings)
      .where(eq(bookings.idempotencyKey, input.idempotencyKey));

    if (same) return same;
  }

  if (input.discount && !member.can(PERMISSIONS.priceOverride)) {
    throw new ORPCError('FORBIDDEN', {
      message: `You need the ${PERMISSIONS.priceOverride} permission to give a discount`,
    });
  }

  const tour = await loadTour(tx, departure.tourId);

  const sale = input.channelId ? await assertChannelSells(tx, input.channelId, departure, 0) : null;

  const holdId = await holdFor(tx, member, departure, input);

  const price = await quote(tx, tour.id, {
    ...input,
    passengers: input.passengers.map((passenger) => ({
      passengerType: passenger.passengerType ?? 'adult',
      singleRoom: passenger.singleRoom ?? false,
    })),
    commissionPercent: input.commissionPercent ?? sale?.commissionPercent ?? 0,
    departureId: departure.id,
    startDate: departure.startDate,
  });

  const policy = tour.cancellationPolicy.length
    ? tour.cancellationPolicy
    : (await settingsOf(tx, member.orgId)).defaultCancellationPolicy;

  if (input.depositAmount > price.total) throw conflict('The deposit is more than the total');

  const [saved] = await tx
    .insert(bookings)
    .values({
      ...input,
      channel: sale?.channel.kind ?? input.channel,
      orgId: member.orgId,
      number: await nextBookingNumber(tx, member.orgId),
      tourId: tour.id,
      itineraryId: departure.itineraryId,
      status: holdId ? 'on_hold' : 'pending',
      holdId,
      currency: tour.currency,
      price,
      totalAmount: price.total,
      cancellationPolicy: policy,
      createdBy: member.userId,
    })
    .returning(bookingColumns);

  const booking = found(saved, 'The booking was not saved');

  await tx.insert(passengers).values(
    input.passengers.map((passenger) => ({
      ...passenger,
      orgId: member.orgId,
      bookingId: booking.id,
      departureId: departure.id,
    })),
  );
  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.booking.created',
    entityType: 'booking',
    entityId: booking.id,
    customerId: booking.customerId,
    payload: {
      bookingId: booking.id,
      number: booking.number,
      tourId: tour.id,
      departureId: departure.id,
      channelId: booking.channelId,
      passengers: input.passengers.length,
      total: booking.totalAmount,
      currency: booking.currency,
    },
    summary: `Booked ${tour.name} (${departure.startDate}) for ${input.passengers.length}`,
    actorUserId: member.userId,
  });

  return booking;
};

const create = writes(PERMISSIONS.bookingManage)
  .input(CreateInput)
  .output(Booking)
  .handler(async ({ input, context: { tx, member } }) => {
    for (const passenger of input.passengers) assertPersonalAllowed(member, passenger);

    return createBooking(tx, member, input);
  });

export const createProcedures = { create };
