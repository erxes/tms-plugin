import type { PluginMember } from '@erxes/plugin-sdk';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import type { PASSENGER_DETAILS } from '#/db/schema/catalog.ts';
import { settingsOf } from '../settings/settings.ts';
import { conflict, say } from '../shared.ts';
import type { BookingRow, PassengerRow } from './model.ts';
import { dueAtBooking } from './schedule.ts';

type Detail = (typeof PASSENGER_DETAILS)[number];

const NAMES: Record<Detail | 'personal', string> = {
  lastName: 'last name',
  contact: 'email or phone',
  birthDate: 'birth date',
  nationality: 'nationality',
  documentNumber: 'passport or ID number',
  emergencyContact: 'emergency contact',
  personal: 'personal details',
};

const PERSONAL: Detail[] = ['birthDate', 'documentNumber', 'emergencyContact'];

const shownOf = (details: Detail[], seesPersonal: boolean): (Detail | 'personal')[] => {
  const shown = details.filter((detail) => seesPersonal || !PERSONAL.includes(detail));

  return shown.length < details.length ? [...shown, 'personal'] : shown;
};

const lacks = (person: PassengerRow, detail: Detail) =>
  detail === 'contact' ? !person.email && !person.phone : !person[detail];

export const assertStaffCanConfirm = async (
  tx: Tx,
  member: PluginMember,
  booking: BookingRow,
  people: PassengerRow[],
) => {
  const { confirmNeedsDeposit, confirmNeedsDetails } = await settingsOf(tx, member.orgId);
  const paid = booking.paidAmount - booking.refundedAmount;

  const deposit = confirmNeedsDeposit ? await dueAtBooking(tx, booking) : 0;

  if (paid < deposit) {
    throw conflict(
      'Take the deposit before confirming this booking',
      {},
      { depositAmount: deposit, paidAmount: paid },
    );
  }

  const seesPersonal = member.can(PERMISSIONS.passengerPersonal);

  const missing = people
    .map((person) => ({
      passengerId: person.id,
      name: `${person.firstName} ${person.lastName}`.trim(),
      details: shownOf(
        confirmNeedsDetails.filter((detail) => lacks(person, detail)),
        seesPersonal,
      ),
    }))
    .filter((person) => person.details.length);

  if (missing.length) {
    const passengers = missing.map((person) =>
      say('{{name}} ({{details}})', {
        name: person.name || [say('A passenger')],
        details: person.details.map((detail) => say(NAMES[detail])),
      }),
    );

    throw conflict(
      'Add the missing passenger details first: {{passengers}}',
      { passengers },
      { missing: missing.map(({ passengerId, details }) => ({ passengerId, details })) },
    );
  }
};
