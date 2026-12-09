import { API_SCOPES } from '~/lib/options.ts';

type Scope = (typeof API_SCOPES)[number];

/** What each portal scope lets a channel's website do: the English is the translation key. */
export const SCOPES: { scope: Scope; name: string; hint: [string, string] }[] = [
  {
    scope: 'catalog:read',
    name: 'Read tours and seats',
    hint: ['scope-catalog-hint', 'Published tours, their departures, seats left and price quotes.'],
  },
  {
    scope: 'bookings:read',
    name: 'Read its bookings',
    hint: ['scope-bookings-read-hint', 'Its own holds and bookings, with their payments.'],
  },
  {
    scope: 'bookings:write',
    name: 'Hold, book and cancel',
    hint: [
      'scope-bookings-write-hint',
      'Hold seats, book, change a booking, pay online and cancel.',
    ],
  },
  {
    scope: 'bookings:confirm',
    name: 'Confirm bookings',
    hint: ['scope-bookings-confirm-hint', 'Confirm a booking without staff checking it first.'],
  },
  {
    scope: 'enquiries:write',
    name: 'Receive tour enquiries',
    hint: [
      'scope-enquiries-hint',
      'Accept enquiries for listed tours with dates or prices on request.',
    ],
  },
];

/** The scopes with `scope` turned on or off, in their usual order. */
export const withScope = (scopes: readonly Scope[], scope: Scope, on: boolean) =>
  API_SCOPES.filter((item) => (item === scope ? on : scopes.includes(item)));
