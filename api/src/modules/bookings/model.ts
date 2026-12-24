import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { PASSENGER_TYPES } from '#/db/schema/catalog.ts';
import { bookings, passengers, payments, ROOM_PREFERENCES } from '#/db/schema/bookings.ts';
import { PriceSnapshot } from '#/db/schema/price.ts';
import { customers } from '#/db/schema/customers.ts';

import { repricedAddons } from '../addons/model.ts';
import { quote } from '../pricing/quote.ts';
import { planPayments } from './schedule.ts';
import { BirthDate, CancellationPolicy, Day, found, refuse, Short, Text } from '../shared.ts';

const {
  orgId,
  idempotencyKey,
  requestFingerprint,
  typedName,
  typedEmail,
  typedPhone,
  payingSince,
  depositAmount,
  ...columns
} = getTableColumns(bookings);

export const bookingColumns = columns;

export type BookingRow = Omit<
  typeof bookings.$inferSelect,
  | 'orgId'
  | 'idempotencyKey'
  | 'requestFingerprint'
  | 'typedName'
  | 'typedEmail'
  | 'typedPhone'
  | 'payingSince'
  | 'depositAmount'
>;

export const Booking = createSelectSchema(bookings, {
  price: PriceSnapshot,
  cancellationPolicy: CancellationPolicy,
}).omit({
  orgId: true,
  idempotencyKey: true,
  requestFingerprint: true,
  typedName: true,
  typedEmail: true,
  typedPhone: true,
  payingSince: true,
  depositAmount: true,
});

const { orgId: paymentOrgId, ...paymentFields } = getTableColumns(payments);

/** A booking's core invoice as TMS keeps it. */
export const paymentColumns = paymentFields;

export const Payment = createSelectSchema(payments).omit({ orgId: true });

const text = (column: AnyPgColumn, typed: AnyPgColumn) =>
  sql<string>`coalesce(${column}, ${typed}, '')`;

const day = (column: AnyPgColumn, typed: AnyPgColumn) =>
  sql<string | null>`coalesce(${column}, ${typed})::text`;

export const passengerColumns = {
  id: passengers.id,
  createdAt: passengers.createdAt,
  updatedAt: passengers.updatedAt,
  bookingId: passengers.bookingId,
  departureId: passengers.departureId,
  customerId: passengers.customerId,
  travellerOnly: passengers.travellerOnly,
  takesSeat: passengers.takesSeat,
  passengerType: passengers.passengerType,
  roomType: passengers.roomType,
  shareWithId: passengers.shareWithId,
  specialRequirements: passengers.specialRequirements,
  attendance: passengers.attendance,
  checkedInAt: passengers.checkedInAt,
  firstName: text(customers.firstName, passengers.typedFirstName),
  lastName: text(customers.lastName, passengers.typedLastName),
  email: text(customers.email, passengers.typedEmail),
  phone: text(customers.phone, passengers.typedPhone),
  birthDate: day(customers.birthDate, passengers.typedBirthDate),
  nationality: text(customers.nationality, passengers.typedNationality),
  documentType: text(customers.documentType, passengers.typedDocumentType),
  documentNumber: text(customers.documentNumber, passengers.typedDocumentNumber),
  documentExpiry: day(customers.documentExpiry, passengers.typedDocumentExpiry),
  emergencyContact: text(customers.emergencyContact, passengers.typedEmergencyContact),
  dietaryRequirements: text(customers.dietaryRequirements, passengers.typedDietaryRequirements),
};

export const selectPassengers = (tx: Tx) =>
  tx
    .select(passengerColumns)
    .from(passengers)
    .leftJoin(customers, eq(customers.customerId, passengers.customerId));

export type PassengerRow = Awaited<ReturnType<typeof selectPassengers>>[number];

/** Documents, birth date and emergency contact: shown only with the personal-data permission. */
const PERSONAL = [
  'birthDate',
  'documentType',
  'documentNumber',
  'documentExpiry',
  'emergencyContact',
] as const;

const PERSONAL_PERMISSION = PERMISSIONS.passengerPersonal;

const Travel = createSelectSchema(customers).pick({
  firstName: true,
  lastName: true,
  birthDate: true,
  nationality: true,
  documentType: true,
  documentNumber: true,
  documentExpiry: true,
  emergencyContact: true,
  dietaryRequirements: true,
});

export const Passenger = createSelectSchema(passengers)
  .pick({
    id: true,
    createdAt: true,
    updatedAt: true,
    bookingId: true,
    departureId: true,
    customerId: true,
    travellerOnly: true,
    takesSeat: true,
    passengerType: true,
    roomType: true,
    shareWithId: true,
    specialRequirements: true,
    attendance: true,
    checkedInAt: true,
  })
  .extend(Travel.shape)
  .extend({ email: z.string(), phone: z.string(), personalHidden: z.boolean() });

/** Whether a new passenger of this type takes a departure seat, under the organisation's setting. */
export const takesSeat = (passengerType: string | undefined, infantsTakeSeats: boolean) =>
  passengerType !== 'infant' || infantsTakeSeats;

/** The seats these passengers take: each fixed when they were added. */
export const seatsTakenBy = (people: readonly { takesSeat: boolean }[]) =>
  people.filter((person) => person.takesSeat).length;

export const PassengerInput = z.object({
  /**
   * A traveller who is only a passenger of this booking: no core customer is found or made, and
   * their name and details stay on the row. The booking's customer is a core customer still.
   */
  travellerOnly: z.boolean().optional(),
  customerId: z.string().trim().min(1).max(100).nullable().optional(),
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  passengerType: z.enum(PASSENGER_TYPES).optional(),
  roomType: z.enum(ROOM_PREFERENCES).optional(),
  email: z.union([z.email(), z.literal('')]).optional(),
  phone: Short.optional(),
  birthDate: BirthDate.nullable().optional(),
  nationality: Short.optional(),
  documentType: Short.optional(),
  documentNumber: Short.optional(),
  documentExpiry: Day.nullable().optional(),
  emergencyContact: Short.optional(),
  specialRequirements: Text.optional(),
  dietaryRequirements: Text.optional(),
});

/** A traveller-only passenger's own name and details, as the row keeps them. */
export const typedDetails = (passenger: z.infer<typeof PassengerInput>) => ({
  typedFirstName: passenger.firstName ?? '',
  typedLastName: passenger.lastName ?? '',
  typedEmail: passenger.email ?? '',
  typedPhone: passenger.phone ?? '',
  typedBirthDate: passenger.birthDate ?? null,
  typedNationality: passenger.nationality ?? '',
  typedDocumentType: passenger.documentType ?? '',
  typedDocumentNumber: passenger.documentNumber ?? '',
  typedDocumentExpiry: passenger.documentExpiry ?? null,
  typedEmergencyContact: passenger.emergencyContact ?? '',
  typedDietaryRequirements: passenger.dietaryRequirements ?? '',
});

/** The passenger as this member may see them. */
export const visible =
  (member: PluginMember) =>
  <T extends PassengerRow>(passenger: T) => {
    if (member.can(PERSONAL_PERMISSION)) return { ...passenger, personalHidden: false };

    return {
      ...passenger,
      birthDate: null,
      documentType: '',
      documentNumber: '',
      documentExpiry: null,
      emergencyContact: '',
      personalHidden: true,
    };
  };

/** The personal fields a member without the permission may not set. */
export const assertPersonalAllowed = (
  member: PluginMember,
  input: Partial<Record<(typeof PERSONAL)[number], unknown>>,
) => {
  if (member.can(PERSONAL_PERMISSION)) return;

  const sent = PERSONAL.filter(
    (field) => input[field] !== undefined && input[field] !== null && input[field] !== '',
  );

  if (sent.length) {
    throw refuse('FORBIDDEN', 'You need the {{action}} permission to set {{fields}}', {
      action: PERSONAL_PERMISSION,
      fields: sent.join(', '),
    });
  }
};

/** Statuses before the booking takes its seats. */
const OPEN = ['pending', 'on_hold'] as const;

export const isOpen = (booking: Pick<BookingRow, 'status'>) =>
  (OPEN as readonly string[]).includes(booking.status);

/** The booking, locked until the transaction ends. */
export const lockBooking = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(bookings).where(eq(bookings.id, id)).for('update'))[0],
    'No such booking',
  );

export const passengersOf = (tx: Tx, bookingId: string) =>
  selectPassengers(tx)
    .where(eq(passengers.bookingId, bookingId))
    .orderBy(asc(passengers.createdAt), asc(passengers.id));

/**
 * Prices an unconfirmed booking again from its passengers and the current
 * rules. A confirmed booking keeps the tour price it was confirmed at, and one booked from a
 * quotation keeps the price agreed in it. Either
 * way the add-on lines follow the add-ons it holds now. The payment schedule
 * is planned again when the total changes or the booking `moved` to another
 * departure.
 */
export const reprice = async (
  tx: Tx,
  booking: BookingRow,
  startDate: string,
  { moved = false } = {},
) => {
  const people = await passengersOf(tx, booking.id);

  // A quotation's price was agreed for the trip: passenger changes don't price it again.
  const tourPrice =
    isOpen(booking) && !booking.quotationId
      ? await quote(tx, booking.tourId, {
          departureId: booking.departureId,
          channelId: booking.channelId,
          startDate,
          passengers: people,
          discount: booking.price.discount,
          commissionPercent: booking.price.commissionPercent,
          promotion: booking.price.promotion,
        })
      : booking.price;

  const price = await repricedAddons(tx, booking.id, tourPrice);

  if (
    price.total !== booking.totalAmount ||
    JSON.stringify(price.lines) !== JSON.stringify(booking.price.lines)
  ) {
    await tx
      .update(bookings)
      .set({ price, totalAmount: price.total })
      .where(eq(bookings.id, booking.id));
  }

  if (moved || price.total !== booking.totalAmount) {
    await planPayments(tx, booking.id, { startDate, passengers: people.length });
  }
};
