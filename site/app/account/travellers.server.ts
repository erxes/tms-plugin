import { ORPCError } from '@orpc/client';
import { data } from 'react-router';
import { z } from 'zod';
import type { SiteRequest } from '../context.ts';
import { datesOf } from '../format.ts';
import type { Language } from '../languages.ts';

// Who travels on one of the signed-in traveller's bookings, as TMS lets them see and change it.
// Passports, birth dates and emergency contacts never come back: a field says it is on file, and
// a new value typed replaces it; one left empty stays as it was.

export const travellersPage = async (visit: SiteRequest, number: string, language: Language) => {
  const me = visit.guest(null).me.bookings;

  const [booking, state, { today }] = await Promise.all([
    me.get({ number }),
    me.travellers({ number }),
    visit.tms.site(),
  ]);

  return {
    number: booking.number,
    tourName: booking.tourName,
    dates: datesOf(booking.startDate, booking.endDate, language),
    open: state.open,
    today,
    startDate: state.startDate,
    travellers: state.travellers,
  };
};

const Words = z.string().trim().max(200);
const Day = z.union([z.iso.date(), z.literal('')]);

/** What a form sends: empty private fields are left out, so they stay as they are. */
const Sent = z.object({
  passengerId: z.string().min(1),
  firstName: Words.optional(),
  lastName: Words.optional(),
  nationality: Words.optional(),
  documentType: Words.optional(),
  dietaryRequirements: Words.optional(),
  specialRequirements: z.string().trim().max(1000).optional(),
  birthDate: Day.optional(),
  documentNumber: Words.optional(),
  documentExpiry: Day.optional(),
  emergencyContact: Words.optional(),
});

const PRIVATE = ['birthDate', 'documentNumber', 'documentExpiry', 'emergencyContact'] as const;

export type SaveAnswer =
  | { ok: true; passengerId: string }
  | { ok: false; passengerId: string; problem: 'closed' | 'invalid' };

export const saveTraveller = async (visit: SiteRequest, number: string, form: FormData) => {
  const sent = Sent.safeParse(
    Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === 'string')),
  );

  const asked = form.get('passengerId');
  const passengerId = typeof asked === 'string' ? asked : '';

  if (!sent.success) return data<SaveAnswer>({ ok: false, passengerId, problem: 'invalid' });

  const { passengerId: id, ...fields } = sent.data;

  // A private field left empty is not a change: it stays on file.
  const changes = Object.fromEntries(
    Object.entries(fields).filter(
      ([field, value]) =>
        value !== undefined && !(PRIVATE.some((name) => name === field) && value === ''),
    ),
  );

  try {
    await visit.guest(null).me.bookings.updateTraveller({ number, id, ...changes });

    return data<SaveAnswer>({ ok: true, passengerId: id });
  } catch (error) {
    // The page offers no change TMS refuses for whose they are: a refusal is the window closing.
    if (error instanceof ORPCError && error.status === 409) {
      return data<SaveAnswer>({ ok: false, passengerId: id, problem: 'closed' });
    }

    if (error instanceof ORPCError && error.status === 400) {
      return data<SaveAnswer>({ ok: false, passengerId: id, problem: 'invalid' });
    }

    throw error;
  }
};
