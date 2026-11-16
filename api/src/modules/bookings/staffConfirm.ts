import type { Tx } from '#/db/client.ts';
import type { PASSENGER_DETAILS } from '#/db/schema/catalog.ts';
import { settingsOf } from '../settings/settings.ts';
import { conflict } from '../shared.ts';
import type { BookingRow, PassengerRow } from './model.ts';

type Detail = (typeof PASSENGER_DETAILS)[number];

const NAMES: Record<Detail, string> = {
  lastName: 'last name',
  contact: 'email or phone',
  birthDate: 'birth date',
  nationality: 'nationality',
  documentNumber: 'passport or ID number',
  emergencyContact: 'emergency contact',
};

const lacks = (person: PassengerRow, detail: Detail) =>
  detail === 'contact' ? !person.email && !person.phone : !person[detail];

export const assertStaffCanConfirm = async (
  tx: Tx,
  org: string,
  booking: BookingRow,
  people: PassengerRow[],
) => {
  const { confirmNeedsDeposit, confirmNeedsDetails } = await settingsOf(tx, org);
  const paid = booking.paidAmount - booking.refundedAmount;

  if (confirmNeedsDeposit && paid < booking.depositAmount) {
    throw conflict('Take the deposit before confirming this booking', {
      depositAmount: booking.depositAmount,
      paidAmount: paid,
    });
  }

  const missing = people
    .map((person) => ({
      passengerId: person.id,
      name: `${person.firstName} ${person.lastName}`.trim() || 'A passenger',
      details: confirmNeedsDetails.filter((detail) => lacks(person, detail)),
    }))
    .filter((person) => person.details.length);

  if (missing.length) {
    const list = missing
      .map(
        (person) => `${person.name} (${person.details.map((detail) => NAMES[detail]).join(', ')})`,
      )
      .join('; ');

    throw conflict(`Add the missing passenger details first: ${list}`, {
      missing: missing.map(({ passengerId, details }) => ({ passengerId, details })),
    });
  }
};
