import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, gt, ne, sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { departures, itineraries, tours } from '#/db/schema/catalog.ts';
import { say } from '#/sentences.ts';
import { type BookingRow, lockBooking } from '../bookings/model.ts';
import { type DepartureRow, lockDeparture } from '../departures/capacity.ts';
import { type EnquiryRow, loadEnquiry } from '../enquiries/model.ts';
import { ensureChecklist } from '../operations/tasks.ts';
import { contentLanguageOf } from '../settings/settings.ts';
import { conflict, found } from '../shared.ts';
import { bookingForQuote, loadQuotation, quotationRef, type QuotationRow } from './model.ts';
import { planQuoteSuppliers } from './plan-suppliers.ts';
import { hasDepartureCosts, planQuoteCosts } from './plan-costs.ts';

export const PLAN_PERMISSIONS = [
  PERMISSIONS.quotationIssue,
  PERMISSIONS.enquiryView,
  PERMISSIONS.view,
  PERMISSIONS.bookingView,
  PERMISSIONS.departureManage,
  PERMISSIONS.bookingManage,
] as const;

export const assertAccepted = (quote: QuotationRow) => {
  if (quote.status !== 'accepted') throw conflict('Only an accepted quotation is booked');
};

const checklist = {
  en: {
    travellers: 'Verify the final FIT traveller list',
    services: 'Verify FIT services and confirm any suppliers',
    guide: 'Arrange the requested FIT guide',
    transport: 'Arrange the requested FIT transport',
  },
  mn: {
    travellers: 'Хувийн аяллын эцсийн нэрсийг шалгах',
    services: 'Хувийн аяллын үйлчилгээг шалгаж, нийлүүлэгчдийг баталгаажуулах',
    guide: 'Хувийн аяллын хүссэн хөтөчийг томилох',
    transport: 'Хувийн аяллын хүссэн тээврийг зохицуулах',
  },
};

export const needsTransport = (enquiry: EnquiryRow, quote: QuotationRow) =>
  Boolean(enquiry.transport || quote.days.some((day) => day.transport));

/** Finish the reviewed handoff in the same transaction as its unique departure and booking. */
export const finishPlan = async (
  tx: Tx,
  member: PluginMember,
  quote: QuotationRow,
  enquiry: EnquiryRow,
  booking: BookingRow,
  departure: { id: string; code: string; startDate: string; endDate: string },
) => {
  const lines = await planQuoteCosts(tx, member, departure.id, quote);
  await planQuoteSuppliers(tx, member, departure, quote, lines);

  const language = await contentLanguageOf(tx);
  const titles = checklist[language];

  await ensureChecklist(tx, member, departure.id, [
    titles.travellers,
    titles.services,
    ...(enquiry.guideNeeded ? [titles.guide] : []),
    ...(needsTransport(enquiry, quote) ? [titles.transport] : []),
  ]);

  const reference = quotationRef(enquiry, quote);
  const link = { bookingId: booking.id, departureId: departure.id };

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.quotation.departure_planned',
    entityType: 'enquiry',
    entityId: enquiry.id,
    customerId: enquiry.customerId,
    payload: { enquiryId: enquiry.id, quotationId: quote.id, ...link },
    summary: say('quotationDeparturePlanned', { quotation: reference, departure: departure.code }),
    actorUserId: member.userId,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'tms.quotation.departure_planned',
    targetType: 'departure',
    targetId: departure.id,
    targetLabel: departure.code,
    changes: { quotationId: quote.id, itineraryId: booking.itineraryId, ...link },
  });
};

/** Older conversions used the same itinerary reference, but left sales open and wrote no costs. */
export const legacyPlanProblem = async (
  tx: Tx,
  quote: QuotationRow,
  enquiry: EnquiryRow,
  booking: BookingRow,
  departure: DepartureRow,
) => {
  if (
    booking.status !== 'pending' &&
    booking.status !== 'confirmed' &&
    booking.status !== 'on_hold'
  )
    return 'This booking is no longer eligible for departure planning';

  if (departure.status !== 'draft' && departure.status !== 'open' && departure.status !== 'closed')
    return 'The existing departure has already started or was cancelled';

  if (
    departure.fitPlanReviewedAt ||
    booking.channelId ||
    booking.customerId !== enquiry.customerId ||
    booking.tourId !== departure.tourId ||
    booking.itineraryId !== departure.itineraryId ||
    booking.currency !== quote.currency ||
    booking.totalAmount !== quote.sellingTotal
  )
    return 'The existing booking no longer matches the accepted quotation and its private departure';

  const [trip] = await tx
    .select({
      kind: tours.kind,
      currency: tours.currency,
      notes: itineraries.notes,
      status: itineraries.status,
    })
    .from(tours)
    .innerJoin(itineraries, eq(itineraries.tourId, tours.id))
    .where(and(eq(tours.id, booking.tourId), eq(itineraries.id, booking.itineraryId ?? '')));

  if (
    trip?.kind !== 'private' ||
    trip.status !== 'published' ||
    trip.currency !== quote.currency ||
    trip.notes !== quotationRef(enquiry, quote)
  )
    return 'The existing booking no longer matches the accepted quotation and its private departure';

  const [another] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.departureId, departure.id), ne(bookings.id, booking.id)))
    .limit(1);

  const [hold] = await tx
    .select({ id: holds.id })
    .from(holds)
    .where(
      and(
        eq(holds.departureId, departure.id),
        eq(holds.status, 'active'),
        gt(holds.expiresAt, sql`now()`),
        ne(holds.id, booking.holdId ?? ''),
      ),
    )
    .limit(1);

  if (another || hold) return 'Review other bookings or holds on this departure before planning it';

  if (await hasDepartureCosts(tx, departure.id))
    return 'This departure already has costs. Review them before importing quotation costs';

  return null;
};

export const planExisting = async (
  tx: Tx,
  member: PluginMember,
  input: { quotationId: string; departureId: string; startDate: string; endDate: string },
) => {
  const quote = await loadQuotation(tx, input.quotationId, true);

  assertAccepted(quote);

  const original = found(await bookingForQuote(tx, quote.id), 'No such booking');
  const booking = await lockBooking(tx, original.id);

  if (booking.departureId !== input.departureId)
    throw conflict('The booking or departure dates changed. Review the plan again');

  const departure = await lockDeparture(tx, booking.departureId);

  if (departure.fitPlanReviewedAt) return booking;

  if (departure.startDate !== input.startDate || departure.endDate !== input.endDate)
    throw conflict('The booking or departure dates changed. Review the plan again');

  const enquiry = await loadEnquiry(tx, quote.enquiryId);
  const problem = await legacyPlanProblem(tx, quote, enquiry, booking, departure);

  if (problem) throw conflict(problem);

  await tx
    .update(departures)
    .set({ fitPlanReviewedAt: new Date(), status: 'closed', readyAt: null, readyBy: null })
    .where(eq(departures.id, departure.id));
  await finishPlan(tx, member, quote, enquiry, booking, departure);

  return booking;
};
