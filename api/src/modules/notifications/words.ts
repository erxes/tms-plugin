import type { CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import { fill } from '#/sentences.ts';
import { digitsOf } from '../shared.ts';

export type Language = (typeof CONTENT_LANGUAGES)[number];

/**
 * What TMS's notifications say, in English and in Mongolian, with `{{slots}}` for their data:
 * booking numbers, departure codes, tour names, amounts and dates. Core shows a notification's
 * text as it was sent, so TMS writes it in the organisation's content language. A slot never
 * takes a suffix in Mongolian: the data stays as it is in both.
 */
const WORDS = {
  // To the team.
  newBooking: ['New booking {{number}}', 'Шинэ захиалга {{number}}'],
  bookingConfirmed: ['Booking {{number}} confirmed', 'Захиалга {{number}} баталгаажсан'],
  bookingCancelled: ['Booking {{number}} cancelled', 'Захиалга {{number}} цуцлагдсан'],
  bookingPaid: ['Booking {{number}} paid in full', 'Захиалга {{number}} бүрэн төлөгдсөн'],
  bookingMoved: ['Booking {{number}} moved', 'Захиалга {{number}} шилжсэн'],
  balanceDue: ['Balance due on {{number}}', 'Захиалга {{number}}: төлөх үлдэгдэлтэй'],
  fromChannel: ['from a sales channel', 'борлуулалтын сувгаар'],
  byStaff: ['by staff', 'ажилтан бүртгэсэн'],
  soldOut: ['{{code}} is sold out', '{{code}} хуваарь дүүрсэн'],
  almostFullOne: [
    '{{code}} is almost full: 1 seat left',
    '{{code}} хуваарь бараг дүүрсэн: 1 суудал үлдсэн',
  ],
  almostFull: [
    '{{code}} is almost full: {{left}} seats left',
    '{{code}} хуваарь бараг дүүрсэн: {{left}} суудал үлдсэн',
  ],
  departureRescheduled: [
    '{{code}} now starts {{date}}',
    '{{code}} хуваарийн шинэ эхлэх өдөр: {{date}}',
  ],
  departureCancelled: ['{{code}} cancelled', '{{code}} хуваарь цуцлагдсан'],
  taskAssigned: ['Task for you: {{task}}', 'Танд оногдсон ажил: {{task}}'],
  resourceAssigned: ['You are on {{code}}', 'Таныг {{code}} хуваарьт томилсон'],
  costToApprove: ['Cost to approve on {{code}}', '{{code}} хуваарьт батлах зардал бий'],
  departureStarts: ['{{code}} starts {{date}}', '{{code}} хуваарь эхлэх өдөр: {{date}}'],
  belowMinimum: [
    '{{code}} is below its minimum: {{confirmed}} of {{minimum}} travellers',
    '{{code}} хуваарь доод тоондоо хүрээгүй: {{minimum}} аялагчаас {{confirmed}}',
  ],
  // To travellers.
  yourBookingConfirmed: [
    'Your booking {{number}} is confirmed',
    'Таны {{number}} захиалга баталгаажлаа',
  ],
  yourBookingCancelled: [
    'Your booking {{number}} is cancelled',
    'Таны {{number}} захиалга цуцлагдлаа',
  ],
  yourBookingPaid: [
    'Booking {{number}} is paid in full',
    '{{number}} захиалгын төлбөр бүрэн төлөгдлөө',
  ],
  yourBookingMoved: [
    'Your booking {{number}} moved to {{date}}',
    'Таны {{number}} захиалгыг шилжүүллээ, шинэ өдөр: {{date}}',
  ],
  yourBalanceDue: ['Balance due for booking {{number}}', '{{number}} захиалгын төлөх үлдэгдэл'],
  received: ['{{amount}} received', '{{amount}} хүлээн авлаа'],
  tourRescheduled: ['{{tour}} now starts {{date}}', '{{tour}}: аялал эхлэх шинэ өдөр {{date}}'],
  yourTripStarts: ['Your trip starts {{date}}', 'Таны аялал эхлэх өдөр: {{date}}'],
  seatFree: ['A seat is free on {{tour}}', '{{tour}}: 1 суудал сул байна'],
  seatsFree: ['{{seats}} seats are free on {{tour}}', '{{tour}}: {{seats}} суудал сул байна'],
  confirmBefore: ['Confirm before {{time}}', 'Баталгаажуулах эцсийн хугацаа: {{time}}'],
  // To both.
  leftToPay: ['{{amount}} left to pay by {{date}}', '{{amount}} төлөх, эцсийн хугацаа {{date}}'],
  overdue: [
    '{{amount}} overdue since {{date}}',
    '{{amount}} хугацаа хэтэрсэн, төлөх өдөр {{date}}',
  ],
} as const satisfies Record<string, readonly [string, string]>;

export type Words = keyof typeof WORDS;

/** The words, amounts and days of a notification in `language`. */
export const noticeWords = (language: Language) => ({
  say: (words: Words, values: Record<string, string | number> = {}) =>
    fill(WORDS[words][language === 'en' ? 0 : 1], values),
  /** `MNT 20,000.00` or `₮ 20,000.00`, from minor units. */
  amount: (minor: number, currency: string) =>
    new Intl.NumberFormat(language, { style: 'currency', currency }).format(
      minor / 10 ** digitsOf(currency),
    ),
  /** A calendar day: `Dec 20` or `12-р сарын 20`. */
  day: (date: string) =>
    new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${date}T00:00:00Z`),
    ),
});

export type NoticeWords = ReturnType<typeof noticeWords>;
