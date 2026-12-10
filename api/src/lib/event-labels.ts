import { z } from 'zod';

/** An event's family: `tms.<family>.<what happened>`. */
const Family = z.enum([
  'tour',
  'departure',
  'booking',
  'hold',
  'resource',
  'task',
  'cost',
  'supplier',
  'channel',
  'listing',
  'enquiry',
  'quotation',
  'waitlist',
]);

/** What a family's events are about, singular: the builder lists their fields as "The tour …". */
const RECORDS: Record<z.infer<typeof Family>, string> = {
  tour: 'Tour',
  departure: 'Departure',
  booking: 'Tour booking',
  hold: 'Seat hold',
  resource: 'Resource',
  task: 'Operation task',
  cost: 'Cost',
  supplier: 'Supplier',
  channel: 'Sales channel',
  listing: 'Channel listing',
  enquiry: 'Enquiry',
  quotation: 'Quotation',
  waitlist: 'Waitlist entry',
};

export const eventRecordLabel = (type: string) => RECORDS[Family.parse(type.split('.')[1])];
