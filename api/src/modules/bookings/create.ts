import { approvedItinerary } from '../tours/approvedItinerary.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { BOOKING_CHANNELS, type CancellationTier } from '#/db/schema/catalog.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { type PriceSnapshot } from '#/db/schema/price.ts';
import { callsCore } from '#/orpc.ts';
import { AddonChoice, choicesOf, saveChoices } from '../addons/choices.ts';
import { withAddons } from '../addons/model.ts';
import {
  acceptsAgreedBooking,
  assertOnSale,
  assertSeats,
  type DepartureRow,
  lockDeparture,
} from '../departures/capacity.ts';
import { assertChannelSells } from '../distribution/allocation.ts';
import { quote } from '../pricing/quote.ts';
import { checkNewValues, NewValues, storeNew } from '../properties/properties.ts';
import { infantsTakeSeatsOf, nextBookingNumber, settingsOf } from '../settings/settings.ts';
import { conflict, found, Id, Money, Percent, refuse, Short, Text } from '../shared.ts';
import { PromoCode } from '../promotions/model.ts';
import { withPromotion } from '../promotions/redeem.ts';
import { loadTour } from '../tours/tours.ts';
import { claimOffer } from '../waitlist/model.ts';
import { IdempotencyKey, isLive, loadHold, placeHold, resizeHold } from './holds.ts';
import {
  assertPersonalAllowed,
  Booking,
  bookingColumns,
  type BookingRow,
  PassengerInput,
  takesSeat,
} from './model.ts';
import { type BookingPeople, resolvePeople, savePeople } from './people.ts';
import { bookingForRetry, bookingRequest, lockBookingRequest, repeatedBooking } from './retry.ts';
import { planPayments } from './schedule.ts';
import { say } from '#/sentences.ts';

export const CreateInput = z.object({
  departureId: Id,
  /** The core customer who books and pays; without one, the contact, or else the first passenger. */
  customerId: Id.nullable().default(null),
  contactName: Short.default(''),
  contactEmail: z.union([z.email(), z.literal('')]).default(''),
  contactPhone: Short.default(''),
  channel: z.enum(BOOKING_CHANNELS).default('direct'),
  channelId: Id.nullable().default(null),
  agentName: Short.default(''),
  commissionPercent: Percent.optional(),
  discount: Money.default(0),
  /** A promo code: its terms come off the price after the discount. */
  promoCode: PromoCode.optional(),
  passengers: z.array(PassengerInput).min(1).max(500),
  /** Add-ons of the tour taken with the booking. */
  addons: z.array(AddonChoice).max(200).default([]),
  /** Seats already held (by a cart in another plugin): the booking takes them over. */
  holdId: Id.optional(),
  /** Hold seats while the booking waits for confirmation. Without it, nothing is kept. */
  hold: z.boolean().default(true),
  externalReference: Short.nullable().default(null),
  notes: Text.default(''),
  /** A retried request with the same key returns the first booking. */
  idempotencyKey: IdempotencyKey.optional(),
});

export type CreateInput = z.infer<typeof CreateInput>;

/**
 * A price agreed in an accepted quotation: the booking keeps it as it is, instead of pricing the
 * passengers from the tour's rules, and remembers the quotation.
 */
export interface AgreedPrice {
  quotationId: string;
  price: PriceSnapshot;
}

/** The hold the booking keeps its seats in, if any: one seat per passenger who takes one. */
const holdFor = async (
  tx: Tx,
  member: PluginMember,
  departure: DepartureRow,
  input: CreateInput,
  seats: number,
) => {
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

/** The cancellation policy a booking on the tour is sold with: the tour's, else the company's. */
export const policyOf = async (
  tx: Tx,
  org: string,
  tour: { cancellationPolicy: CancellationTier[] },
) =>
  tour.cancellationPolicy.length
    ? tour.cancellationPolicy
    : (await settingsOf(tx, org)).defaultCancellationPolicy;

/**
 * The booking's price with the add-ons chosen at today's prices: the quotation's agreed price, or
 * the tour's for its passengers. A quotation's add-ons are its own lines, so it takes none here.
 */
const priceFor = async (
  tx: Tx,
  { tourId, currency, departure }: { tourId: string; currency: string; departure: DepartureRow },
  input: CreateInput,
  {
    commissionPercent,
    agreed,
    customerId,
  }: { commissionPercent: number; agreed: AgreedPrice | undefined; customerId: string },
) => {
  if (agreed) {
    if (input.addons.length) throw conflict('A booking from a quotation takes no add-ons');

    if (input.promoCode) throw conflict('A booking from a quotation keeps its agreed price');

    return { price: agreed.price, chosen: [] };
  }

  const quoted = await quote(tx, tourId, {
    ...input,
    passengers: input.passengers.map((passenger) => ({
      passengerType: passenger.passengerType ?? 'adult',
      roomType: passenger.roomType ?? 'twin',
    })),
    commissionPercent,
    departureId: departure.id,
    startDate: departure.startDate,
  });

  const extras = await choicesOf(tx, tourId, input.addons, input.passengers.length);

  const price = withAddons(quoted, extras.lines);

  return {
    price: input.promoCode
      ? await withPromotion(
          tx,
          input.promoCode,
          { id: null, tourId, customerId, currency, channelId: input.channelId },
          price,
        )
      : price,
    chosen: extras.chosen,
  };
};

/** Says on the timeline that the booking was made, in a sentence core translates. */
const announceCreated = (
  tx: Tx,
  member: PluginMember,
  booking: Pick<
    BookingRow,
    'id' | 'number' | 'customerId' | 'channelId' | 'totalAmount' | 'currency'
  >,
  tour: { id: string; name: string },
  departure: { id: string; startDate: string },
  count: number,
) =>
  publishEvent(tx, {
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
      passengers: count,
      total: booking.totalAmount,
      currency: booking.currency,
    },
    summary: say('bookingCreated', {
      tour: tour.name,
      date: departure.startDate,
      count,
    }),
    actorUserId: member.userId,
  });

export const createBooking = async (
  tx: Tx,
  member: PluginMember,
  input: CreateInput,
  people: BookingPeople,
  agreed?: AgreedPrice,
  request = bookingRequest(input, 'member', agreed),
) => {
  await lockBookingRequest(tx, member.orgId, request);

  const same = await bookingForRetry(tx, request, true);

  if (same) return same;

  const departure = await lockDeparture(tx, input.departureId);

  if (input.discount && !member.can(PERMISSIONS.priceOverride)) {
    throw refuse('FORBIDDEN', 'You need the {{action}} permission to give a discount', {
      action: PERMISSIONS.priceOverride,
    });
  }

  const tour = await loadTour(tx, departure.tourId);

  const sale = input.channelId ? await assertChannelSells(tx, input.channelId, departure, 0) : null;

  const infantsTakeSeats = await infantsTakeSeatsOf(tx);

  const seats = input.passengers.filter((passenger) =>
    takesSeat(passenger.passengerType, infantsTakeSeats),
  ).length;

  if (seats === 0) throw conflict('A booking needs at least one traveller who takes a seat');

  const privateBooking = acceptsAgreedBooking(departure, agreed?.quotationId ?? null);

  if (privateBooking) {
    if (input.hold || input.holdId || input.channelId)
      throw conflict('A departure planned from a quotation stays closed to sales');

    await assertSeats(tx, departure, seats);
  }

  const holdId = privateBooking ? null : await holdFor(tx, member, departure, input, seats);

  const { price, chosen } = await priceFor(
    tx,
    { tourId: tour.id, currency: tour.currency, departure },
    input,
    {
      commissionPercent: input.commissionPercent ?? sale?.commissionPercent ?? 0,
      agreed,
      customerId: people.booker.id,
    },
  );

  const policy = await policyOf(tx, member.orgId, tour);

  const [saved] = await tx
    .insert(bookings)
    .values({
      ...input,
      customerId: people.booker.id,
      channel: sale?.channel.kind ?? input.channel,
      orgId: member.orgId,
      number: await nextBookingNumber(tx, member.orgId),
      tourId: tour.id,
      itineraryId: departure.itineraryId ?? (await approvedItinerary(tx, tour.id)),
      status: holdId ? 'on_hold' : 'pending',
      holdId,
      currency: tour.currency,
      price,
      totalAmount: price.total,
      promotionId: price.promotion?.promotionId ?? null,
      cancellationPolicy: policy,
      quotationId: agreed?.quotationId ?? null,
      requestFingerprint: request.fingerprint,
      createdBy: member.userId,
    })
    .returning(bookingColumns);

  const booking = found(saved, 'The booking was not saved');

  if (holdId) await claimOffer(tx, holdId, booking.id);

  const passengerIds = await savePeople(tx, member.orgId, booking, input, people, infantsTakeSeats);

  await saveChoices(tx, { orgId: member.orgId, id: booking.id }, chosen, passengerIds);
  await planPayments(tx, booking.id, {
    startDate: departure.startDate,
    passengers: input.passengers.length,
  });
  await announceCreated(tx, member, booking, tour, departure, input.passengers.length);

  return booking;
};

const create = callsCore(PERMISSIONS.bookingManage)
  .route({
    summary:
      'Book a departure for passengers, holding seats unless `hold` is false; a matching retry returns the existing booking',
  })
  .input(CreateInput.extend({ values: NewValues.default({}) }))
  .output(Booking)
  .handler(async ({ input: { values: patch, ...input }, context: { member } }) => {
    for (const passenger of input.passengers) assertPersonalAllowed(member, passenger);

    const request = bookingRequest(input, 'member', { values: patch });
    const same = await repeatedBooking(member.orgId, request);

    if (same) return same;

    const people = await resolvePeople(member.orgId, input);
    const values = await checkNewValues(member, 'booking', patch);

    return withOrg(member.orgId, async (tx) => {
      await lockBookingRequest(tx, member.orgId, request);
      const retry = await bookingForRetry(tx, request, true);

      if (retry) return retry;

      const booking = await createBooking(tx, member, input, people, undefined, request);

      await storeNew(tx, member, 'booking', booking.id, values);

      return booking;
    });
  });

export const createProcedures = { create };
