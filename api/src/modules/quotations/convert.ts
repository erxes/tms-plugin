import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { bookings, type PriceSnapshot } from '#/db/schema/bookings.ts';
import { departures, itineraries, itineraryDays, tours } from '#/db/schema/catalog.ts';
import { addDays } from '#/lib/days.ts';
import { callsCore } from '#/orpc.ts';
import { CreateInput, createBooking } from '../bookings/create.ts';
import type { BookingPeople } from '../bookings/people.ts';
import { resolveCustomer } from '../customers/link.ts';
import { Booking, bookingColumns, PassengerInput, takesSeat } from '../bookings/model.ts';
import { nextCode } from '../departures/code.ts';
import { moveEnquiry } from '../enquiries/enquiries.ts';
import { enquiryName, type EnquiryRow, loadEnquiry } from '../enquiries/model.ts';
import { infantsTakeSeatsOf } from '../settings/settings.ts';
import { conflict, Day, found, Id } from '../shared.ts';
import { resolveCompany } from '../suppliers/company.ts';
import { savedTaken, tourColumns } from '../tours/tours.ts';
import { announce } from '../tours/events.ts';
import { loadQuotation, quotationRef, type QuotationRow } from './model.ts';
import { say } from '#/sentences.ts';

/** A traveller's name, if known yet: it can be added on the booking later. */
const Traveller = PassengerInput.pick({ firstName: true, lastName: true });

/** The passenger types in the quotation's order: its adults, then children, then infants. */
const typesOf = (quotation: QuotationRow) => [
  ...Array.from({ length: quotation.adults }, () => 'adult' as const),
  ...Array.from({ length: quotation.children }, () => 'child' as const),
  ...Array.from({ length: quotation.infants }, () => 'infant' as const),
];

const bookingFor = async (tx: Tx, quotationId: string) =>
  (await tx.select(bookingColumns).from(bookings).where(eq(bookings.quotationId, quotationId)))[0];

/** The quotation as the audit log names it: the enquiry, then the version. */
const label = (enquiry: EnquiryRow, quotation: QuotationRow) =>
  `${enquiryName(enquiry)} · #${quotation.option} · v${quotation.version}`;

/** The price agreed: one line for the whole trip, as the quotation sold it. */
const agreedPrice = (enquiry: EnquiryRow, quotation: QuotationRow): PriceSnapshot => ({
  pricingMode: 'on_request',
  lines: [
    {
      label: `Agreed price · ${quotationRef(enquiry, quotation)}`,
      labelKey: 'agreed_price',
      reference: quotationRef(enquiry, quotation),
      passengerType: 'group',
      quantity: 1,
      unitPrice: quotation.sellingTotal,
      amount: quotation.sellingTotal,
      ruleId: quotation.id,
    },
  ],
  subtotal: quotation.sellingTotal,
  discount: 0,
  total: quotation.sellingTotal,
  commissionPercent: 0,
  commission: 0,
  quotedAt: (quotation.issuedAt ?? quotation.decidedAt ?? new Date()).toISOString(),
});

/**
 * The trip's own record: a private trip (no catalogue product, never listed, no core product)
 * that runs and is priced on request, with the quotation's programme as its published itinerary.
 * Departures and bookings need a tour; this keeps unrelated trips from sharing one.
 */
const tailorMade = async (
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
      status: 'published',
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
    .set({ status: 'published', publishedAt: new Date() })
    .where(eq(itineraries.id, itineraryId));

  return { tour, itineraryId, durationDays };
};

/** A departure only this booking travels on: its seats are the quoted travellers, with no cutoff. */
const privateDeparture = async (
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
      code: await nextCode(tx, `${trip.tour.code}-${startDate.replaceAll('-', '')}`),
      startDate,
      endDate: addDays(startDate, trip.durationDays - 1),
      capacity: seats,
      minParticipants: 1,
      status: 'open',
      notes: 'Private departure for a tailor-made booking',
      createdBy: member.userId,
    })
    .returning({ id: departures.id, code: departures.code, startDate: departures.startDate });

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

interface Booked {
  quotationId: string;
  enquiry: EnquiryRow;
  passengers: z.infer<typeof CreateInput>['passengers'];
  people: BookingPeople;
  agency: { primaryName: string } | null;
  input: { startDate: string };
}

/** Says on the enquiry's timeline and in the audit log which booking the quotation became. */
const recordBooked = async (
  tx: Tx,
  member: PluginMember,
  enquiry: EnquiryRow,
  quotation: QuotationRow,
  made: { bookingId: string; number: string; tourId: string; departureId: string },
) => {
  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.quotation.booked',
    entityType: 'enquiry',
    entityId: enquiry.id,
    customerId: enquiry.customerId,
    payload: {
      enquiryId: enquiry.id,
      enquiryNumber: enquiry.number,
      quotationId: quotation.id,
      option: quotation.option,
      version: quotation.version,
      total: quotation.sellingTotal,
      currency: quotation.currency,
      reason: '',
      ...made,
    },
    summary: say('quotationBooked', {
      quotation: quotationRef(enquiry, quotation),
      number: made.number,
    }),
    actorUserId: member.userId,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'tms.quotation.booked',
    targetType: 'tms.quotation',
    targetId: quotation.id,
    targetLabel: label(enquiry, quotation),
    changes: made,
  });
};

/** Under the quotation's lock: the tour, the private departure and the booking, or the booking made before. */
const book = async (tx: Tx, member: PluginMember, booked: Booked) => {
  const { enquiry, passengers, people, agency } = booked;
  const locked = await loadQuotation(tx, booked.quotationId, true);
  const again = await bookingFor(tx, locked.id);

  if (again) return again;

  if (locked.status !== 'accepted') throw conflict('Only an accepted quotation is booked');

  const trip = await tailorMade(tx, member, enquiry, locked);

  const infantsTakeSeats = await infantsTakeSeatsOf(tx);

  const departure = await privateDeparture(
    tx,
    member,
    trip,
    booked.input.startDate,
    passengers.filter((passenger) => takesSeat(passenger.passengerType, infantsTakeSeats)).length,
  );

  const booking = await createBooking(
    tx,
    member,
    CreateInput.parse({
      departureId: departure.id,
      customerId: enquiry.customerId,
      channel: agency ? 'agent' : 'direct',
      agentName: agency?.primaryName ?? '',
      passengers,
      hold: false,
      notes: quotationRef(enquiry, locked),
    }),
    people,
    { quotationId: locked.id, price: agreedPrice(enquiry, locked) },
  );

  await recordBooked(tx, member, enquiry, locked, {
    bookingId: booking.id,
    number: booking.number,
    tourId: trip.tour.id,
    departureId: departure.id,
  });
  await moveEnquiry(tx, member, await loadEnquiry(tx, enquiry.id, true), 'booked');

  return booking;
};

/**
 * Books an accepted quotation: a tailor-made tour from its programme, a private departure on the
 * chosen date and a booking at the agreed price, all in one transaction. A repeat returns the
 * booking it made, so a retried request never books twice.
 */
const convert = callsCore(PERMISSIONS.quotationIssue, PERMISSIONS.bookingManage)
  .route({
    summary:
      'Book an accepted quotation: a private tour from its programme, a departure on the chosen date and a booking at the agreed price, once',
  })
  .input(
    z.object({
      quotationId: Id,
      startDate: Day,
      /**
       * The traveller row the customer who buys takes, if they travel (0 is the first); null
       * when they don't. Their choice never changes the quoted travellers.
       */
      customerSlot: z.int().min(0).max(499).nullable().default(null),
      /** One per quoted traveller: its adults, then children, then infants. Names may come later. */
      travellers: z.array(Traveller).min(1).max(500),
    }),
  )
  .output(Booking)
  .handler(async ({ input, context: { member } }) => {
    const { quotation, enquiry, booked } = await withOrg(member.orgId, async (tx) => {
      const row = await loadQuotation(tx, input.quotationId);

      return {
        quotation: row,
        enquiry: await loadEnquiry(tx, row.enquiryId),
        booked: await bookingFor(tx, row.id),
      };
    });

    if (booked) return booked;

    if (quotation.status !== 'accepted') throw conflict('Only an accepted quotation is booked');

    const types = typesOf(quotation);

    if (input.travellers.length !== types.length) {
      throw conflict('The quotation is for {{count}} travellers: give a row for each', {
        count: types.length,
      });
    }

    if (input.customerSlot !== null && input.customerSlot >= types.length) {
      throw conflict(
        'The quotation has {{count}} travellers: the customer can take row 1 to {{count}}',
        {
          count: types.length,
        },
      );
    }

    const passengers = input.travellers.map((traveller, index) => ({
      ...traveller,
      passengerType: types[index] ?? 'adult',
    }));

    // The customer buys, and travels only in the row the member gave them. Every other
    // traveller is a passenger of the booking, not a customer: nobody new is made in core.
    const booker = await resolveCustomer(member.orgId, { customerId: enquiry.customerId });

    const people = {
      booker,
      travellers: passengers.map((_passenger, index) =>
        index === input.customerSlot ? booker : null,
      ),
    };

    const agency = enquiry.companyId
      ? await resolveCompany(member.orgId, { companyId: enquiry.companyId })
      : null;

    return withOrg(member.orgId, (tx) =>
      book(tx, member, { quotationId: quotation.id, enquiry, passengers, people, agency, input }),
    );
  });

export const quotationConvert = { convert };
