import { isBirthDate, isPhone } from '../inputs.ts';
import type { Draft } from './jar.server.ts';
import type { Detail, FieldProblems } from './order.server.ts';
import type { PassengerType } from './views.server.ts';

// The checkout form as the page holds it while the visitor types. Passports, birth dates and
// emergency contacts live only here, in the page, until the booking is sent.

export interface TravellerForm {
  /** The traveller's place among those held, as the list's key: `adult-1`. */
  slot: string;
  type: PassengerType;
  firstName: string;
  lastName: string;
  singleRoom: boolean;
  email: string;
  phone: string;
  birthDate: string;
  nationality: string;
  documentNumber: string;
  emergencyContact: string;
}

/** A type, not an interface, so it goes as JSON in a fetcher's submit. */
export type ContactForm = {
  name: string;
  email: string;
  phone: string;
};

export type { Detail, FieldProblems };

const blank = (type: PassengerType, slot: string): TravellerForm => ({
  slot,
  type,
  firstName: '',
  lastName: '',
  singleRoom: false,
  email: '',
  phone: '',
  birthDate: '',
  nationality: '',
  documentNumber: '',
  emergencyContact: '',
});

/** One traveller per seat type held, keeping what was typed for each place already. */
export const travellersFor = (
  counts: { adults: number; children: number; infants: number },
  before: TravellerForm[],
  draft: Draft | null = null,
) => {
  const types: PassengerType[] = [
    ...Array.from({ length: counts.adults }, () => 'adult' as const),
    ...Array.from({ length: counts.children }, () => 'child' as const),
    ...Array.from({ length: counts.infants }, () => 'infant' as const),
  ];

  return types.map((type, at) => {
    const typed = before[at];
    const saved = draft?.travellers[at];
    const slot = `traveller-${at + 1}`;

    if (typed?.type === type) return typed;

    return saved ? { ...blank(type, slot), ...saved } : blank(type, slot);
  });
};

/** What a field lacks, in the page's words. */
export const problemText = (
  problems: FieldProblems,
  field: string,
  t: (words: string) => string,
) => {
  const problem = problems[field];

  if (problem === 'required') return t('Fill this in');

  if (problem === 'email') return t('Write an email address, like name@example.com');

  if (problem === 'phone') return t('Write a phone number, like +976 9911 2233');

  if (problem === 'birthDate') return t('Write a date of birth up to today');

  return undefined;
};

/** What the page checks before sending, so the visitor sees what is missing at once. */
export const missingIn = (
  travellers: Omit<TravellerForm, 'slot' | 'type' | 'singleRoom'>[],
  details: Detail[],
): FieldProblems => {
  const problems: FieldProblems = {};

  travellers.forEach((traveller, at) => {
    if (!traveller.firstName.trim()) problems[`travellers.${at}.firstName`] = 'required';

    for (const detail of details) {
      const empty =
        detail === 'contact'
          ? !traveller.email.trim() && !traveller.phone.trim()
          : !traveller[detail].trim();

      if (empty)
        problems[`travellers.${at}.${detail === 'contact' ? 'email' : detail}`] = 'required';
    }

    if (traveller.phone.trim() && !isPhone(traveller.phone.trim()))
      problems[`travellers.${at}.phone`] = 'phone';

    if (traveller.birthDate && !isBirthDate(traveller.birthDate))
      problems[`travellers.${at}.birthDate`] = 'birthDate';
  });

  return problems;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const contactMissing = (contact: ContactForm, travelling: boolean): FieldProblems => {
  const problems: FieldProblems = {};

  if (!travelling && !contact.name.trim()) problems['contact.name'] = 'required';

  if (!contact.email.trim()) problems['contact.email'] = 'required';
  else if (!EMAIL.test(contact.email.trim())) problems['contact.email'] = 'email';

  if (!contact.phone.trim()) problems['contact.phone'] = 'required';
  else if (!isPhone(contact.phone.trim())) problems['contact.phone'] = 'phone';

  return problems;
};

/** Seats the travellers take: infants only when the company seats them. */
export const seatsOf = (
  counts: { adults: number; children: number; infants: number },
  infantsTakeSeats: boolean,
) => counts.adults + counts.children + (infantsTakeSeats ? counts.infants : 0);

/** What the booking sends of a traveller: their type comes from the seats held, in order. */
export const sentOf = (traveller: TravellerForm) => ({
  firstName: traveller.firstName,
  lastName: traveller.lastName,
  singleRoom: traveller.singleRoom,
  email: traveller.email,
  phone: traveller.phone,
  birthDate: traveller.birthDate,
  nationality: traveller.nationality,
  documentNumber: traveller.documentNumber,
  emergencyContact: traveller.emergencyContact,
});
