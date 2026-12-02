import { CustomerNotificationChannel, RoleKey } from '@erxes/core-contract';
import { z } from 'zod';
import type { EventType } from '#/timelines.ts';
import { Id } from '../shared.ts';

type Responsible = 'booker' | 'crew' | 'assignee' | 'assigned';

interface Notice {
  label: string;
  triggers: readonly EventType[];
  when?: (payload: Record<string, unknown>) => boolean;
  responsible?: Responsible;
  on: boolean;
  roles: readonly string[];
  toResponsible: boolean;
  traveller?: true;
  days?: number;
}

const MANAGERS = ['owner', 'admin'] as const;

const SEATS_TAKEN = [
  'tms.booking.confirmed',
  'tms.booking.moved',
  'tms.booking.passenger_added',
  'tms.departure.capacity_changed',
] as const;

const KEYS = [
  'tms.booking.created',
  'tms.booking.confirmed',
  'tms.booking.cancelled',
  'tms.booking.paid',
  'tms.booking.moved',
  'tms.departure.almost_full',
  'tms.departure.sold_out',
  'tms.departure.rescheduled',
  'tms.departure.cancelled',
  'tms.task.assigned',
  'tms.resource.assigned',
  'tms.cost.actual_recorded',
  'tms.booking.balance_due',
  'tms.departure.starting_soon',
  'tms.departure.below_minimum',
  'tms.waitlist.offered',
] as const;

export type NoticeKey = (typeof KEYS)[number];

export const REMINDERS = [
  'tms.booking.balance_due',
  'tms.departure.starting_soon',
  'tms.departure.below_minimum',
] as const satisfies readonly NoticeKey[];

export type ReminderKey = (typeof REMINDERS)[number];

const NOTICES: Record<NoticeKey, Notice> = {
  'tms.booking.created': {
    label: 'New booking',
    triggers: ['tms.booking.created'],
    responsible: 'booker',
    on: true,
    roles: MANAGERS,
    toResponsible: true,
  },
  'tms.booking.confirmed': {
    label: 'Booking confirmed',
    triggers: ['tms.booking.confirmed'],
    responsible: 'booker',
    on: false,
    roles: [],
    toResponsible: true,
    traveller: true,
  },
  'tms.booking.cancelled': {
    label: 'Booking cancelled',
    triggers: ['tms.booking.cancelled'],
    responsible: 'booker',
    on: true,
    roles: MANAGERS,
    toResponsible: true,
    traveller: true,
  },
  'tms.booking.paid': {
    label: 'Booking paid in full',
    triggers: ['tms.booking.paid'],
    responsible: 'booker',
    on: true,
    roles: [],
    toResponsible: true,
    traveller: true,
  },
  'tms.booking.moved': {
    label: 'Booking moved to another departure',
    triggers: ['tms.booking.moved'],
    responsible: 'booker',
    on: true,
    roles: [],
    toResponsible: true,
    traveller: true,
  },
  'tms.departure.almost_full': {
    label: 'Departure almost full',
    triggers: SEATS_TAKEN,
    on: true,
    roles: MANAGERS,
    toResponsible: false,
  },
  'tms.departure.sold_out': {
    label: 'Departure sold out',
    triggers: SEATS_TAKEN,
    on: true,
    roles: MANAGERS,
    toResponsible: false,
  },
  'tms.departure.rescheduled': {
    label: 'Departure rescheduled',
    triggers: ['tms.departure.updated'],
    when: (payload) => payload.rescheduled === true,
    responsible: 'crew',
    on: true,
    roles: [],
    toResponsible: true,
    traveller: true,
  },
  'tms.departure.cancelled': {
    label: 'Departure cancelled',
    triggers: ['tms.departure.cancelled'],
    responsible: 'crew',
    on: true,
    roles: MANAGERS,
    toResponsible: true,
  },
  'tms.task.assigned': {
    label: 'Task assigned',
    triggers: ['tms.task.assigned'],
    responsible: 'assignee',
    on: true,
    roles: [],
    toResponsible: true,
  },
  'tms.resource.assigned': {
    label: 'Put on a departure',
    triggers: ['tms.resource.assigned'],
    responsible: 'assigned',
    on: true,
    roles: [],
    toResponsible: true,
  },
  'tms.cost.actual_recorded': {
    label: 'Cost to approve',
    triggers: ['tms.cost.actual_recorded'],
    on: true,
    roles: MANAGERS,
    toResponsible: false,
  },
  'tms.booking.balance_due': {
    label: 'Balance due',
    triggers: [],
    responsible: 'booker',
    on: true,
    roles: [],
    toResponsible: true,
    traveller: true,
    days: 14,
  },
  'tms.departure.starting_soon': {
    label: 'Departure starting soon',
    triggers: [],
    responsible: 'crew',
    on: true,
    roles: [],
    toResponsible: true,
    traveller: true,
    days: 3,
  },
  'tms.departure.below_minimum': {
    label: 'Below minimum travellers',
    triggers: [],
    on: true,
    roles: MANAGERS,
    toResponsible: false,
    days: 7,
  },
  'tms.waitlist.offered': {
    label: 'Seats offered from the waitlist',
    triggers: ['tms.waitlist.offered'],
    on: false,
    roles: [],
    toResponsible: false,
    traveller: true,
  },
};

export const NoticeRule = z.object({
  notice: z.enum(KEYS),
  on: z.boolean(),
  userIds: z.array(Id).max(100),
  roles: z.array(RoleKey).max(20),
  responsible: z.boolean(),
  travellerOn: z.boolean(),
  travellerChannels: z
    .array(CustomerNotificationChannel)
    .max(2)
    .refine((channels) => new Set(channels).size === channels.length, 'each once'),
  days: z.int().min(1).max(90).nullable(),
});

export type NoticeRule = z.infer<typeof NoticeRule>;

export const tellsTravellers = (key: NoticeKey) => NOTICES[key].traveller === true;

export const NoticeRules = z
  .array(NoticeRule)
  .max(KEYS.length)
  .refine((rules) => new Set(rules.map((rule) => rule.notice)).size === rules.length, 'each once')
  .refine(
    (rules) =>
      rules.every(
        (rule) =>
          tellsTravellers(rule.notice) || (!rule.travellerOn && !rule.travellerChannels.length),
      ),
    'travellers hear only about their bookings and trips',
  )
  .refine(
    (rules) =>
      rules.every((rule) => (rule.days === null) === (NOTICES[rule.notice].days === undefined)),
    'only reminders have days',
  );

const defaultOf = (notice: NoticeKey): NoticeRule => {
  const { on, roles, toResponsible } = NOTICES[notice];
  const traveller = tellsTravellers(notice);

  return {
    notice,
    on,
    userIds: [],
    roles: [...roles],
    responsible: toResponsible,
    travellerOn: traveller,
    travellerChannels: [],
    days: NOTICES[notice].days ?? null,
  };
};

const SavedRule = z.looseObject({ notice: z.enum(KEYS) });

export const rulesOf = (saved: unknown): NoticeRule[] => {
  const rows = z.array(z.unknown()).safeParse(saved);
  const parsed = rows.success ? rows.data : [];

  const known = new Map(
    parsed.flatMap((row) => {
      const named = SavedRule.safeParse(row);

      if (!named.success) return [];

      const rule = NoticeRule.safeParse({ ...defaultOf(named.data.notice), ...named.data });

      return rule.success ? [[rule.data.notice, rule.data] as const] : [];
    }),
  );

  return KEYS.map((key) => known.get(key) ?? defaultOf(key));
};

export const responsibleOf = (key: NoticeKey) => NOTICES[key].responsible;

export const noticesFor = (type: string, payload: Record<string, unknown>) =>
  KEYS.filter(
    (key) =>
      (NOTICES[key].days === undefined
        ? NOTICES[key].triggers.some((trigger) => trigger === type)
        : key === type) &&
      (NOTICES[key].when?.(payload) ?? true),
  );

export const NOTIFICATION_KINDS = KEYS.map((kind) => ({ kind, label: NOTICES[kind].label }));
