import type { NoticeKey } from './values.ts';

interface Meta {
  label: string;
  hint: string;
  responsible?: string;
  traveller?: string;
}

export const META: Record<NoticeKey, Meta> = {
  'tms.booking.created': {
    label: 'New booking',
    hint: 'Made online, by a sales channel or by staff.',
    responsible: 'Who made the booking',
  },
  'tms.booking.confirmed': {
    label: 'Booking confirmed',
    hint: 'A booking is confirmed.',
    responsible: 'Who made the booking',
    traveller: 'Your booking is confirmed.',
  },
  'tms.booking.cancelled': {
    label: 'Booking cancelled',
    hint: 'One booking is cancelled. A cancelled departure sends its own notice instead.',
    responsible: 'Who made the booking',
    traveller: 'Your booking is cancelled. Also sent when its departure is cancelled.',
  },
  'tms.booking.paid': {
    label: 'Paid in full',
    hint: 'The last payment for a booking comes in.',
    responsible: 'Who made the booking',
    traveller: 'A receipt: your booking is paid in full.',
  },
  'tms.booking.moved': {
    label: 'Booking moved',
    hint: 'A booking moves to another departure.',
    responsible: 'Who made the booking',
    traveller: 'Your booking moved to new dates.',
  },
  'tms.departure.almost_full': {
    label: 'Almost full',
    hint: 'Only a few seats are left unconfirmed: 10% or 2, whichever is more.',
  },
  'tms.departure.sold_out': { label: 'Sold out', hint: 'Every seat is confirmed.' },
  'tms.departure.rescheduled': {
    label: 'Rescheduled',
    hint: 'A departure gets new dates.',
    responsible: 'Its guides and drivers',
    traveller: 'Your trip has new dates.',
  },
  'tms.departure.cancelled': {
    label: 'Departure cancelled',
    hint: 'A departure is cancelled with all its bookings.',
    responsible: 'Its guides and drivers',
  },
  'tms.task.assigned': {
    label: 'Task given',
    hint: 'Someone is given a task on a departure.',
    responsible: 'The person given the task',
  },
  'tms.resource.assigned': {
    label: 'Put on a departure',
    hint: 'A guide, driver or staff member is put on a departure.',
    responsible: 'The person put on it',
  },
  'tms.cost.actual_recorded': {
    label: 'Cost to approve',
    hint: 'An actual cost is entered and waits for approval.',
  },
  'tms.booking.balance_due': {
    label: 'Balance due',
    hint: 'A confirmed booking still owes money as its trip gets close.',
    responsible: 'Who made the booking',
    traveller: 'How much is left to pay before the trip.',
  },
  'tms.departure.starting_soon': {
    label: 'Departure soon',
    hint: 'A departure is about to start.',
    responsible: 'Its guides and drivers',
    traveller: 'Your trip starts soon.',
  },
  'tms.departure.below_minimum': {
    label: 'Below minimum',
    hint: 'A departure close to its date has fewer confirmed travellers than it needs.',
  },
  'tms.waitlist.offered': {
    label: 'Seats offered from the waitlist',
    hint: 'Freed seats are held for a traveller on the waitlist.',
    traveller: 'Seats are held for you: book them before the offer runs out.',
  },
};

export const GROUPS: { title: string; notices: NoticeKey[] }[] = [
  {
    title: 'Bookings',
    notices: [
      'tms.booking.created',
      'tms.booking.confirmed',
      'tms.booking.cancelled',
      'tms.booking.paid',
      'tms.booking.moved',
      'tms.waitlist.offered',
    ],
  },
  {
    title: 'Departures',
    notices: [
      'tms.departure.almost_full',
      'tms.departure.sold_out',
      'tms.departure.rescheduled',
      'tms.departure.cancelled',
    ],
  },
  {
    title: 'Operations',
    notices: ['tms.task.assigned', 'tms.resource.assigned', 'tms.cost.actual_recorded'],
  },
  {
    title: 'Reminders',
    notices: [
      'tms.booking.balance_due',
      'tms.departure.starting_soon',
      'tms.departure.below_minimum',
    ],
  },
];
