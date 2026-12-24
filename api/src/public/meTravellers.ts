import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { bookings, passengers } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { dayIn } from '#/lib/days.ts';
import { lockBooking } from '#/modules/bookings/model.ts';
import { timezoneOf } from '#/modules/settings/settings.ts';
import { BirthDate, conflict, Day, found, Id, refuse } from '#/modules/shared.ts';
import { BookingNumber } from './payments.ts';
import { base, mine } from './traveller.ts';

// The signed-in traveller keeps the details of who travels on their booking up to date: their own
// travel details (TMS's profile of them, `tms_customers`) and those of travellers who are on the
// booking only. A companion who is a customer of their own keeps theirs: only a name shows.
// Passports, birth dates and emergency contacts are never read back, only whether they are on
// file; and audit names the fields changed, never their values.

const CHANGEABLE = new Set(['pending', 'on_hold', 'confirmed']);

const Text = z.string().trim().max(200);

const Changes = z.object({
  firstName: Text.optional(),
  lastName: Text.optional(),
  nationality: Text.optional(),
  birthDate: BirthDate.nullable().optional(),
  documentType: Text.optional(),
  documentNumber: Text.optional(),
  documentExpiry: Day.nullable().optional(),
  emergencyContact: Text.optional(),
  dietaryRequirements: Text.optional(),
  specialRequirements: z.string().trim().max(1000).optional(),
});

const Traveller = z.object({
  id: z.string(),
  passengerType: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  /** `you`: the signed-in traveller; `booking`: on this booking only; `other`: a customer of their own. */
  whose: z.enum(['you', 'booking', 'other']),
  nationality: z.string(),
  documentType: z.string(),
  dietaryRequirements: z.string(),
  specialRequirements: z.string(),
  /** Which private details are on file; their values never leave TMS here. */
  onFile: z.object({
    birthDate: z.boolean(),
    documentNumber: z.boolean(),
    documentExpiry: z.boolean(),
    emergencyContact: z.boolean(),
  }),
});

const Travellers = z.object({
  /** Whether the details may change now: before the booking cut-off and the first day. */
  open: z.boolean(),
  startDate: z.string(),
  bookingCutoff: z.string().nullable(),
  travellers: z.array(Traveller),
});

const rowsOf = (tx: Tx, bookingId: string) =>
  tx
    .select({ passenger: passengers, profile: customers })
    .from(passengers)
    .leftJoin(customers, eq(customers.customerId, passengers.customerId))
    .where(eq(passengers.bookingId, bookingId))
    .orderBy(passengers.createdAt);

type Row = Awaited<ReturnType<typeof rowsOf>>[number];

const whoseOf = ({ passenger }: Row, me: string) => {
  if (passenger.travellerOnly || !passenger.customerId) return 'booking' as const;

  return passenger.customerId === me ? ('you' as const) : ('other' as const);
};

const viewOf = (row: Row, me: string): z.infer<typeof Traveller> => {
  const whose = whoseOf(row, me);
  const { passenger, profile } = row;
  const own = whose === 'booking';
  const hidden = whose === 'other';

  const details = {
    nationality: own ? passenger.typedNationality : (profile?.nationality ?? ''),
    documentType: own ? passenger.typedDocumentType : (profile?.documentType ?? ''),
    dietaryRequirements: own
      ? passenger.typedDietaryRequirements
      : (profile?.dietaryRequirements ?? ''),
    birthDate: own ? passenger.typedBirthDate : (profile?.birthDate ?? null),
    documentNumber: own ? passenger.typedDocumentNumber : (profile?.documentNumber ?? ''),
    documentExpiry: own ? passenger.typedDocumentExpiry : (profile?.documentExpiry ?? null),
    emergencyContact: own ? passenger.typedEmergencyContact : (profile?.emergencyContact ?? ''),
  };

  return {
    id: passenger.id,
    passengerType: passenger.passengerType,
    firstName: own ? passenger.typedFirstName : (profile?.firstName ?? ''),
    lastName: own ? passenger.typedLastName : (profile?.lastName ?? ''),
    whose,
    nationality: hidden ? '' : details.nationality,
    documentType: hidden ? '' : details.documentType,
    dietaryRequirements: hidden ? '' : details.dietaryRequirements,
    specialRequirements: hidden ? '' : passenger.specialRequirements,
    onFile: {
      birthDate: !hidden && Boolean(details.birthDate),
      documentNumber: !hidden && Boolean(details.documentNumber),
      documentExpiry: !hidden && Boolean(details.documentExpiry),
      emergencyContact: !hidden && Boolean(details.emergencyContact),
    },
  };
};

/** The booking's status and window, and whether its travellers may change now. */
const windowOf = async (tx: Tx, bookingId: string) => {
  const [row] = await tx
    .select({
      status: bookings.status,
      startDate: departures.startDate,
      bookingCutoff: departures.bookingCutoff,
    })
    .from(bookings)
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .where(eq(bookings.id, bookingId));

  const { status, startDate, bookingCutoff } = found(row, 'No such booking');
  const today = dayIn(await timezoneOf(tx));

  return {
    open:
      CHANGEABLE.has(status) &&
      today < startDate &&
      (!bookingCutoff || bookingCutoff.getTime() > Date.now()),
    startDate,
    bookingCutoff: bookingCutoff?.toISOString() ?? null,
  };
};

const list = base
  .route({
    method: 'GET',
    path: '/me/bookings/{number}/travellers',
    summary:
      "Who travels on one of their bookings, with the details they may change; private details only say they're on file",
    tags: ['Bookings'],
  })
  .input(z.object({ number: BookingNumber }))
  .output(Travellers)
  .handler(({ input, context }) =>
    withOrg(context.customer.orgId, async (tx) => {
      const id = await mine(tx, context, input.number);
      const me = context.customer.customerId;

      return {
        ...(await windowOf(tx, id)),
        travellers: (await rowsOf(tx, id)).map((row) => viewOf(row, me)),
      };
    }),
  );

const NAMES = new Set(['firstName', 'lastName']);

/** Writes the changes where the traveller's details live: their profile, or the booking's row. */
const save = async (
  tx: Tx,
  row: Row,
  whose: 'you' | 'booking',
  changes: z.infer<typeof Changes>,
) => {
  const { specialRequirements, firstName, lastName, ...travel } = changes;
  const { passenger } = row;

  if (specialRequirements !== undefined) {
    await tx
      .update(passengers)
      .set({ specialRequirements, updatedAt: new Date() })
      .where(eq(passengers.id, passenger.id));
  }

  if (whose === 'you') {
    if (Object.values(travel).some((value) => value !== undefined)) {
      await tx
        .update(customers)
        .set(travel)
        .where(eq(customers.customerId, passenger.customerId ?? ''));
    }

    return;
  }

  await tx
    .update(passengers)
    .set({
      typedFirstName: firstName,
      typedLastName: lastName,
      typedNationality: travel.nationality,
      typedBirthDate: travel.birthDate,
      typedDocumentType: travel.documentType,
      typedDocumentNumber: travel.documentNumber,
      typedDocumentExpiry: travel.documentExpiry,
      typedEmergencyContact: travel.emergencyContact,
      typedDietaryRequirements: travel.dietaryRequirements,
      updatedAt: new Date(),
    })
    .where(eq(passengers.id, passenger.id));
};

const update = base
  .route({
    method: 'PATCH',
    path: '/me/bookings/{number}/travellers/{id}',
    summary:
      'Change the details of a traveller on one of their bookings: their own, or one on the booking only; before the cut-off',
    tags: ['Bookings'],
  })
  .input(Changes.extend({ number: BookingNumber, id: Id }))
  .output(Traveller)
  .handler(({ input: { number, id, ...changes }, context }) => {
    if (!context.member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
    }

    return withOrg(context.customer.orgId, async (tx) => {
      const bookingId = await mine(tx, context, number);
      const booking = await lockBooking(tx, bookingId);
      const me = context.customer.customerId;

      const { open, startDate } = await windowOf(tx, booking.id);

      if (!open) throw conflict('These details can no longer change online: contact the company');

      if (changes.documentExpiry && changes.documentExpiry < startDate) {
        throw refuse('BAD_REQUEST', 'This document expires before the trip starts');
      }

      const row = (await rowsOf(tx, booking.id)).find((each) => each.passenger.id === id);

      if (!row) throw new ORPCError('NOT_FOUND', { message: 'No such traveller' });

      const whose = whoseOf(row, me);

      const fields = Object.entries(changes).flatMap(([field, value]) =>
        value === undefined ? [] : [field],
      );

      if (whose === 'other')
        throw conflict('This traveller keeps their own details: they change them');

      if (whose === 'you' && fields.some((field) => NAMES.has(field))) {
        throw conflict('Change your name in your profile');
      }

      await save(tx, row, whose, changes);
      await recordAudit(tx, {
        orgId: context.customer.orgId,
        userId: context.member.userId,
        action: 'tms.booking.traveller_changed',
        targetType: 'booking',
        targetId: booking.id,
        targetLabel: booking.number,
        // The fields only: passports and birth dates never go to the audit log.
        changes: { passengerId: id, fields },
      });

      const [after] = (await rowsOf(tx, booking.id)).filter((each) => each.passenger.id === id);

      return viewOf(found(after, 'No such traveller'), me);
    });
  });

export const meTravellerRoutes = { travellers: list, updateTraveller: update };
