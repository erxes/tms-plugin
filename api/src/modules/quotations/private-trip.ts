import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { departures, itineraries, itineraryDays, tours } from '#/db/schema/catalog.ts';
import { addDays } from '#/lib/days.ts';
import { say } from '#/sentences.ts';
import { nextCode } from '../departures/code.ts';
import { enquiryName, type EnquiryRow } from '../enquiries/model.ts';
import { found } from '../shared.ts';
import { announce } from '../tours/events.ts';
import { savedTaken, tourColumns } from '../tours/tours.ts';
import { quotationRef, type QuotationRow } from './model.ts';

/**
 * The trip's own record: a private trip (no catalogue product, never listed, no core product)
 * that runs and is priced on request, with the quotation's programme as its published itinerary.
 * Departures and bookings need a tour; this keeps unrelated trips from sharing one.
 */
export const tailorMade = async (
  tx: Tx,
  member: PluginMember,
  enquiry: EnquiryRow,
  quotation: QuotationRow,
) => {
  const durationDays = Math.max(...quotation.days.map((day) => day.dayNumber));
  const code = `E${enquiry.number}-${quotation.option}V${quotation.version}`;

  const [saved] = await tx
    .insert(tours)
    .values({
      orgId: member.orgId,
      code,
      name: [quotation.label, enquiryName(enquiry)].filter(Boolean).join(' · ').slice(0, 200),
      destination: enquiry.destinations.join(', ').slice(0, 200),
      market: enquiry.market,
      kind: 'private',
      scheduling: 'on_request',
      pricingMode: 'on_request',
      durationDays,
      description: quotation.customerNotes || `Tailor-made for ${enquiryName(enquiry)}`,
      included: quotation.included,
      excluded: quotation.excluded,
      currency: quotation.currency,
      status: 'draft',
      createdBy: member.userId,
    })
    .returning(tourColumns)
    .catch(savedTaken(code));

  const tour = found(saved, 'The tour was not saved');

  await announce(tx, member, 'tms.tour.created', tour);

  const [itinerary] = await tx
    .insert(itineraries)
    .values({
      orgId: member.orgId,
      tourId: tour.id,
      version: 1,
      notes: quotationRef(enquiry, quotation),
    })
    .returning({ id: itineraries.id });

  const itineraryId = found(itinerary, 'The itinerary was not saved').id;

  // Days go in while it is a draft; publishing then freezes them, as the itinerary editor does.
  await tx.insert(itineraryDays).values(
    quotation.days.map((day, position) => ({
      ...day,
      position,
      orgId: member.orgId,
      itineraryId,
    })),
  );
  await tx
    .update(itineraries)
    .set({
      status: 'published',
      publishedAt: new Date(),
      publication: { contentLanguage: tour.contentLanguage, translations: [] },
    })
    .where(eq(itineraries.id, itineraryId));

  return { tour, itineraryId, durationDays };
};

/** A departure only this booking travels on: its seats are the quoted travellers, with no cutoff. */
export const privateDeparture = async (
  tx: Tx,
  member: PluginMember,
  trip: Awaited<ReturnType<typeof tailorMade>>,
  startDate: string,
  seats: number,
) => {
  const [saved] = await tx
    .insert(departures)
    .values({
      orgId: member.orgId,
      tourId: trip.tour.id,
      itineraryId: trip.itineraryId,
      fitPlanReviewedAt: new Date(),
      code: await nextCode(tx, `${trip.tour.code}-${startDate.replaceAll('-', '')}`),
      startDate,
      endDate: addDays(startDate, trip.durationDays - 1),
      capacity: seats,
      minParticipants: 1,
      status: 'closed',
      notes: 'Private departure for a tailor-made booking',
      createdBy: member.userId,
    })
    .returning({
      id: departures.id,
      code: departures.code,
      startDate: departures.startDate,
      endDate: departures.endDate,
    });

  const departure = found(saved, 'The departure was not saved');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.departure.created',
    entityType: 'departure',
    entityId: departure.id,
    payload: {
      departureId: departure.id,
      tourId: trip.tour.id,
      startDate,
      capacity: seats,
    },
    summary: say('departureScheduled', { tour: trip.tour.name, date: startDate }),
    actorUserId: member.userId,
  });

  return departure;
};
