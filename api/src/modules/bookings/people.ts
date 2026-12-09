import type { Customer } from '@erxes/core-contract';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { passengers } from '#/db/schema/bookings.ts';
import { inOrder } from '#/lib/sequence.ts';
import {
  filled,
  linkCustomer,
  type Person,
  resolveCustomer,
  resolveCustomers,
  splitName,
} from '../customers/link.ts';
import { found } from '../shared.ts';
import { type PassengerInput, takesSeat, typedDetails } from './model.ts';

/** Who books and travels: what `resolvePeople` reads of a booking's input. */
export interface PeopleInput {
  customerId: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  passengers: z.infer<typeof PassengerInput>[];
}

/**
 * Who books, and who travels: each passenger's core customer, or null for a traveller who is
 * only a passenger of this booking (named on the row, maybe later).
 */
export interface BookingPeople {
  booker: Customer;
  travellers: (Customer | null)[];
}

const nameOf = (person: Person) =>
  `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim().toLowerCase();

const isBooker = (passenger: Person, booker: Person) =>
  !passenger.customerId &&
  nameOf(passenger) !== '' &&
  nameOf(passenger) === nameOf(booker) &&
  (!passenger.phone || passenger.phone === booker.phone) &&
  (!passenger.email || passenger.email === booker.email);

/**
 * Whether a channel's passenger gave contact details of their own, not the booker's: a companion
 * typed with the booker's email or phone is no one's customer record but the booker's.
 */
const ownContact = (passenger: Person, booker: Person) =>
  Boolean(
    (passenger.email && passenger.email.toLowerCase() !== (booker.email ?? '').toLowerCase()) ||
    (passenger.phone && passenger.phone !== booker.phone),
  );

const namedBooker = (input: PeopleInput): Person | undefined => {
  if (input.customerId) return { customerId: input.customerId };

  return input.contactName || input.contactEmail || input.contactPhone
    ? { ...splitName(input.contactName), phone: input.contactPhone, email: input.contactEmail }
    : undefined;
};

/** Each passenger's core customer, or null for a traveller-only one, who is never looked up. */
const customersOf = async (orgOf: string, people: PeopleInput['passengers']) => {
  const linked = await resolveCustomers(
    orgOf,
    people.filter((person) => !person.travellerOnly),
  );

  return people.map((person) => (person.travellerOnly ? null : (linked.shift() ?? null)));
};

/** The first passenger as the booker, when a channel names no contact. */
const firstPassenger = ({ passengers: [first] }: PeopleInput): Person | undefined =>
  first && {
    firstName: first.firstName,
    lastName: first.lastName,
    phone: first.phone,
    email: first.email,
  };

/**
 * Who books and who travels. From a sales channel (`fromChannel`), only people erxes can tell apart
 * become customers: the booker, and passengers with an email or phone of their own. Anyone else is
 * a traveller on the booking only, so a name typed on a website never makes a duplicate customer.
 */
export const resolvePeople = async (
  orgOf: string,
  input: PeopleInput,
  { fromChannel = false } = {},
): Promise<BookingPeople> => {
  const named = namedBooker(input) ?? (fromChannel ? firstPassenger(input) : undefined);

  if (!named) {
    const travellers = await customersOf(orgOf, input.passengers);

    return {
      booker: found(
        travellers.find((traveller) => traveller !== null),
        'A booking needs a customer who pays: pick one, give a contact, or a passenger who is a customer',
      ),
      travellers,
    };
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

  const travellers = await customersOf(
    orgOf,
    input.passengers.map((passenger) => {
      if (!passenger.travellerOnly && isBooker(passenger, known)) return { customerId: booker.id };

      return fromChannel && !ownContact(passenger, known)
        ? { ...passenger, travellerOnly: true }
        : passenger;
    }),
  );

  return { booker, travellers };
};

/** Links the booker and each customer passenger, and saves every passenger row; returns their ids. */
export const savePeople = async (
  tx: Tx,
  orgOf: string,
  booking: { id: string; departureId: string },
  input: Pick<PeopleInput, 'passengers'>,
  people: BookingPeople,
  infantsTakeSeats: boolean,
) => {
  await linkCustomer(tx, orgOf, people.booker);
  await inOrder(people.travellers, (traveller, index) =>
    traveller
      ? linkCustomer(tx, orgOf, traveller, filled(input.passengers[index] ?? {}))
      : Promise.resolve(),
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
        customerId: people.travellers[index]?.id ?? null,
        travellerOnly: !people.travellers[index],
        ...(!people.travellers[index] && typedDetails(passenger)),
        passengerType: passenger.passengerType,
        takesSeat: takesSeat(passenger.passengerType, infantsTakeSeats),
        roomType: passenger.roomType,
        specialRequirements: passenger.specialRequirements,
      })),
    )
    .returning({ id: passengers.id });

  return saved.map((passenger) => passenger.id);
};
