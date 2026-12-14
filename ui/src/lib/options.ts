import { oneOf as narrowed } from 'erxes-ui';
import type { Inputs } from './api.ts';

// The choices forms offer. `satisfies` ties each list to the API's input, so a
// value the API drops fails the type check here.

export const PASSENGER_TYPES = [
  'adult',
  'child',
  'infant',
] as const satisfies Inputs['prices']['create']['passengerType'][];

/** A passenger's room: twin first, the room most travellers share. */
export const ROOM_PREFERENCES = [
  'twin',
  'double',
  'single',
  'triple',
  'shared',
] as const satisfies NonNullable<Inputs['passengers']['update']['roomType']>[];

export const ROOM_TYPES = [
  'twin',
  'double',
  'single',
  'triple',
] as const satisfies Inputs['rooming']['addRoom']['roomType'][];

export const BOOKING_CHANNELS = [
  'direct',
  'agent',
  'website',
  'api',
] as const satisfies NonNullable<Inputs['bookings']['create']['channel']>[];

export const BOOKING_STATUSES = [
  'pending',
  'on_hold',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
] as const satisfies NonNullable<Inputs['bookings']['list']['status']>[];

export const DEPARTURE_STATUSES = [
  'draft',
  'open',
  'closed',
  'in_progress',
  'completed',
  'cancelled',
] as const satisfies NonNullable<Inputs['departures']['list']['status']>[];

export const TOUR_MARKETS = ['inbound', 'outbound', 'domestic'] as const satisfies NonNullable<
  Inputs['tours']['create']['market']
>[];

export const TOUR_SCHEDULINGS = ['scheduled', 'on_request'] as const satisfies NonNullable<
  Inputs['tours']['create']['scheduling']
>[];

export const PRICING_MODES = [
  'per_person',
  'per_group',
  'on_request',
] as const satisfies NonNullable<Inputs['tours']['create']['pricingMode']>[];

export const TOUR_STATUSES = ['draft', 'published', 'archived'] as const satisfies NonNullable<
  Inputs['tours']['list']['status']
>[];

export const SUPPLIER_STATUSES = ['pending', 'approved', 'inactive'] as const satisfies NonNullable<
  Inputs['suppliers']['list']['status']
>[];

export const RESOURCE_TYPES = [
  'guide',
  'driver',
  'vehicle',
  'equipment',
  'staff',
  'other',
] as const satisfies Inputs['resources']['create']['type'][];

const PERSON_TYPES = [
  'guide',
  'driver',
  'staff',
] as const satisfies Inputs['resources']['create']['type'][];

export const isPerson = (type: string) => PERSON_TYPES.some((person) => person === type);

export const RESOURCE_STATUSES = ['active', 'blocked', 'inactive'] as const satisfies NonNullable<
  Inputs['resources']['create']['status']
>[];

export const TASK_KINDS = [
  'preparation',
  'during',
  'post',
  'incident',
] as const satisfies NonNullable<Inputs['tasks']['create']['kind']>[];

export const COST_CATEGORIES = [
  'accommodation',
  'transport',
  'guide',
  'meals',
  'activity',
  'fees',
  'other',
] as const satisfies NonNullable<Inputs['costs']['addPlanned']['category']>[];

export const SERVICE_UNITS = [
  'per_person',
  'per_group',
  'per_day',
  'per_night',
  'per_unit',
] as const satisfies NonNullable<Inputs['suppliers']['addService']['unit']>[];

export const ADDON_UNITS = ['per_passenger', 'per_booking'] as const satisfies NonNullable<
  Inputs['addons']['create']['unit']
>[];

export const API_SCOPES = [
  'catalog:read',
  'bookings:read',
  'bookings:write',
  'bookings:confirm',
  'enquiries:write',
] as const satisfies NonNullable<Inputs['channels']['update']['portalScopes']>[number][];

export const MTO_JOB_STATUSES = ['draft', 'published'] as const satisfies NonNullable<
  Inputs['mto']['createJob']['status']
>[];

export const EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'internship',
  'temporary',
] as const satisfies NonNullable<Inputs['mto']['createJob']['employmentType']>[];

/** Narrows a form's string to one of `options`, or the first one. */
export const oneOf = <T extends string>(options: readonly [T, ...T[]], value: string): T =>
  narrowed(options, value) ?? options[0];

export const withSaved = <T extends { id: string }>(
  rows: readonly T[],
  saved: readonly (T | undefined)[],
): T[] => {
  const known = new Set(rows.map((row) => row.id));

  return [...rows, ...saved.filter((row): row is T => row !== undefined && !known.has(row.id))];
};

export const ENQUIRY_STATUSES = [
  'new',
  'in_progress',
  'quoted',
  'accepted',
  'booked',
  'lost',
] as const satisfies NonNullable<Inputs['enquiries']['list']['status']>[];

export const QUOTATION_LINE_KINDS = ['supplier', 'additional'] as const satisfies NonNullable<
  Inputs['quotations']['saveLines']['lines'][number]['kind']
>[];
