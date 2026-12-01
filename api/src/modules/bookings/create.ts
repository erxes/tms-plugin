import type { Customer } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { BOOKING_CHANNELS, type CancellationTier } from '#/db/schema/catalog.ts';
import { bookings, passengers } from '#/db/schema/bookings.ts';
import { inOrder } from '#/lib/sequence.ts';
import { callsCore } from '#/orpc.ts';
import {
  filled,
  linkCustomer,
  type Person,
  resolveCustomer,
  resolveCustomers,
  splitName,
} from '../customers/link.ts';
import { AddonChoice, choicesOf, saveChoices } from '../addons/choices.ts';
import { withAddons } from '../addons/model.ts';
import { assertOnSale, type DepartureRow, lockDeparture } from '../departures/capacity.ts';
import { assertChannelSells } from '../distribution/allocation.ts';
import { quote } from '../pricing/quote.ts';
import { checkNewValues, NewValues, storeNew } from '../properties/properties.ts';
import { nextBookingNumber, settingsOf } from '../settings/settings.ts';
import { conflict, found, Id, Money, Percent, refuse, Short, Text } from '../shared.ts';
import { loadTour } from '../tours/tours.ts';
import { claimOffer } from '../waitlist/model.ts';
import { IdempotencyKey, isLive, loadHold, placeHold, resizeHold } from './holds.ts';
import { assertPersonalAllowed, Booking, bookingColumns, PassengerInput } from './model.ts';
import { planPayments } from './schedule.ts';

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

export interface BookingPeople {
  booker: Customer;
  travellers: Customer[];
}

export const repeatedBooking = (orgOf: string, idempotencyKey: string | undefined) =>
  idempotencyKey
    ? withOrg(orgOf, async (tx) => {
        const [same] = await tx
          .select(bookingColumns)
          .from(bookings)
          .where(eq(bookings.idempotencyKey, idempotencyKey));

        return same;
      })
    : undefined;

const nameOf = (person: Person) =>
  `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim().toLowerCase();

const isBooker = (passenger: Person, booker: Person) =>
  !passenger.customerId &&
  nameOf(passenger) !== '' &&
  nameOf(passenger) === nameOf(booker) &&
  (!passenger.phone || passenger.phone === booker.phone) &&
  (!passenger.email || passenger.email === booker.email);

const namedBooker = (input: CreateInput): Person | undefined => {
  if (input.customerId) return { customerId: input.customerId };

  return input.contactName || input.contactEmail || input.contactPhone
    ? { ...splitName(input.contactName), phone: input.contactPhone, email: input.contactEmail }
    : undefined;
};

export const resolvePeople = async (orgOf: string, input: CreateInput): Promise<BookingPeople> => {
  const named = namedBooker(input);

  if (!named) {
    const travellers = await resolveCustomers(orgOf, input.passengers);

    return { booker: found(travellers[0], 'A booking needs a passenger'), travellers };
  }

  const booker = await resolveCustomer(orgOf, named);

  const known: Person = named.customerId
    ? {
        firstName: booker.firstName ?? '',
        lastName: booker.lastName ?? '',
        phone: booker.primaryPhone ?? '',
        email: booker.primaryEmail ?? '',
      }
    : named;

  const travellers = await resolveCustomers(
    orgOf,
    input.passengers.map((passenger) =>
      isBooker(passenger, known) ? { customerId: booker.id } : passenger,
    ),
  );

  return { booker, travellers };
};

const savePeople = async (
  tx: Tx,
  orgOf: string,
  booking: { id: string; departureId: string },
  input: CreateInput,
  people: BookingPeople,
) => {
  await linkCustomer(tx, orgOf, people.booker);
  await inOrder(people.travellers, (traveller, index) =>
    linkCustomer(tx, orgOf, traveller, filled(input.passengers[index] ?? {})),
  );
  const at = Date.now();

  const saved = await tx
    .insert(passengers)
    .values(
      input.passengers.map((passenger, index) => ({
        orgId: orgOf,
        createdAt: new Date(at + index),
        bookingId: booking.id,
        departureId: booking.departureId,
        customerId: people.travellers[index]?.id,
        passengerType: passenger.passengerType,
        singleRoom: passenger.singleRoom,
        specialRequirements: passenger.specialRequirements,
      })),
    )
    .returning({ id: passengers.id });

  return saved.map((passenger) => passenger.id);
};

const policyOf = async (tx: Tx, org: string, tour: { cancellationPolicy: CancellationTier[] }) =>
  tour.cancellationPolicy.length
    ? tour.cancellationPolicy
    : (await settingsOf(tx, org)).defaultCancellationPolicy;

/** The tour's price for the booking's passengers, with the add-ons chosen at today's prices. */
const priceFor = async (
  tx: Tx,
  { tourId, departure }: { tourId: string; departure: DepartureRow },
  input: CreateInput,
  commissionPercent: number,
) => {
  const quoted = await quote(tx, tourId, {
    ...input,
    passengers: input.passengers.map((passenger) => ({
      passengerType: passenger.passengerType ?? 'adult',
      singleRoom: passenger.singleRoom ?? false,
    })),
    commissionPercent,
    departureId: departure.id,
    startDate: departure.startDate,
  });

  const extras = await choicesOf(tx, tourId, input.addons, input.passengers.length);

  return { price: withAddons(quoted, extras.lines), chosen: extras.chosen };
};

const announce = (
  tx: Tx,
  member: PluginMember,
  booking: z.infer<typeof Booking>,
  {
    tour,
    departure,
    travellers,
  }: { tour: { id: string; name: string }; departure: DepartureRow; travellers: number },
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
      passengers: travellers,
      total: booking.totalAmount,
      currency: booking.currency,
    },
    summary: `Booked ${tour.name} (${departure.startDate}) for ${travellers}`,
    actorUserId: member.userId,
  });

export const createBooking = async (
  tx: Tx,
  member: PluginMember,
  input: CreateInput,
  people: BookingPeople,
) => {
  const departure = await lockDeparture(tx, input.departureId);

  if (input.idempotencyKey) {
    const [same] = await tx
      .select(bookingColumns)
      .from(bookings)
      .where(eq(bookings.idempotencyKey, input.idempotencyKey));

    if (same) return same;
  }

  if (input.discount && !member.can(PERMISSIONS.priceOverride)) {
    throw refuse('FORBIDDEN', 'You need the {{action}} permission to give a discount', {
      action: PERMISSIONS.priceOverride,
    });
  }

  const tour = await loadTour(tx, departure.tourId);

  const sale = input.channelId ? await assertChannelSells(tx, input.channelId, departure, 0) : null;

  const holdId = await holdFor(tx, member, departure, input);

  const { price, chosen } = await priceFor(
    tx,
    { tourId: tour.id, departure },
    input,
    input.commissionPercent ?? sale?.commissionPercent ?? 0,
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

  if (holdId) await claimOffer(tx, holdId, booking.id);

  const passengerIds = await savePeople(tx, member.orgId, booking, input, people);

  await saveChoices(tx, { orgId: member.orgId, id: booking.id }, chosen, passengerIds);
  await planPayments(tx, booking.id, {
    startDate: departure.startDate,
    passengers: input.passengers.length,
  });
  await announce(tx, member, booking, { tour, departure, travellers: input.passengers.length });

  return booking;
};

const create = callsCore(PERMISSIONS.bookingManage)
  .route({
    summary:
      'Book a departure for passengers: links core customers, prices it, holds seats unless `hold` is false; idempotent by key',
  })
  .input(CreateInput.extend({ values: NewValues.default({}) }))
  .output(Booking)
  .handler(async ({ input: { values: patch, ...input }, context: { member } }) => {
    for (const passenger of input.passengers) assertPersonalAllowed(member, passenger);

    const same = await repeatedBooking(member.orgId, input.idempotencyKey);

    if (same) return same;

    const people = await resolvePeople(member.orgId, input);
    const values = await checkNewValues(member, 'booking', patch);

    return withOrg(member.orgId, async (tx) => {
      const booking = await createBooking(tx, member, input, people);

      await storeNew(tx, member, 'booking', booking.id, values);

      return booking;
    });
  });

export const createProcedures = { create };
