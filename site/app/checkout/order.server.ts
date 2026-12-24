import { z } from 'zod';
import { contactMissing, missingIn } from './forms.ts';
import type { Counts } from './jar.server.ts';
import { mixOf } from './views.server.ts';

// What the visitor sends to book, checked here before TMS checks it again: each traveller's name
// and the details the company needs, and who books. The booker may not travel; when they say
// they do, they are the first traveller, so TMS knows them as one person, not two.

/** The traveller details a company may need before a trip (TMS `PASSENGER_DETAILS`). */
export type Detail =
  | 'lastName'
  | 'contact'
  | 'birthDate'
  | 'nationality'
  | 'documentNumber'
  | 'emergencyContact';

const Words = z.string().trim().max(100);
const Day = z.union([z.iso.date(), z.literal('')]);
const Email = z.union([z.email().max(200), z.literal('')]);

const Traveller = z.object({
  firstName: Words,
  lastName: Words,
  singleRoom: z.boolean(),
  email: Email.default(''),
  phone: Words.default(''),
  birthDate: Day.default(''),
  nationality: Words.default(''),
  documentNumber: Words.default(''),
  emergencyContact: Words.default(''),
});

const Contact = z.object({
  name: Words,
  email: Email,
  phone: z.string().trim().max(40),
});

export const BookForm = z.object({
  travellers: z.array(Traveller).min(1).max(60),
  contact: Contact,
  travelling: z.boolean(),
  notes: z.string().trim().max(2000).default(''),
  /** The total the visitor saw and accepted, as TMS quoted it. */
  acceptedTotal: z.int().min(0),
});

export type BookForm = z.infer<typeof BookForm>;

/** What a booking is made with: the form without the total accepted, which TMS checks itself. */
export const Ordered = BookForm.omit({ acceptedTotal: true });

export type Ordered = z.infer<typeof Ordered>;

/** A field and what is wrong with it: `travellers.0.lastName: required`. */
export type FieldProblems = Record<string, 'required' | 'email' | 'phone' | 'birthDate'>;

/** What the form still lacks, field by field; empty when TMS may have it. */
export const problemsOf = (form: BookForm, details: Detail[]): FieldProblems => ({
  ...missingIn(form.travellers, details),
  ...contactMissing(form.contact, form.travelling),
});

/** The booker's name: the first traveller's when they travel, else the one they gave. */
const bookerName = (form: Ordered) => {
  const first = form.travellers[0];

  return form.travelling && first
    ? `${first.firstName} ${first.lastName}`.trim()
    : form.contact.name;
};

/** The order as TMS takes it from a website, each traveller typed as the seats were held. */
export const orderOf = (form: Ordered, counts: Counts, idempotencyKey: string) => {
  const mix = mixOf(
    counts,
    form.travellers.map((traveller) => traveller.singleRoom),
  );

  return {
    contactName: bookerName(form),
    contactEmail: form.contact.email,
    contactPhone: form.contact.phone,
    notes: form.notes,
    idempotencyKey,
    passengers: mix.map(({ passengerType, roomType }, at) => {
      const traveller = form.travellers[at];
      const booker = form.travelling && at === 0;

      return {
        passengerType,
        roomType,
        firstName: traveller?.firstName ?? '',
        lastName: traveller?.lastName ?? '',
        email: booker ? form.contact.email : (traveller?.email ?? ''),
        phone: booker ? form.contact.phone : (traveller?.phone ?? ''),
        birthDate: traveller?.birthDate || null,
        nationality: traveller?.nationality ?? '',
        documentNumber: traveller?.documentNumber ?? '',
        emergencyContact: traveller?.emergencyContact ?? '',
      };
    }),
  };
};
