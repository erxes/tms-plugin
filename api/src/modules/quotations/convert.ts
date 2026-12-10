import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import { ContentToken } from '../tours/review.ts';
import { planReviewToken } from './plan.ts';
import { privateDeparture, tailorMade } from './private-trip.ts';
import type { PriceSnapshot } from '#/db/schema/bookings.ts';
import { callsCore } from '#/orpc.ts';
import { CreateInput, createBooking } from '../bookings/create.ts';
import type { BookingPeople } from '../bookings/people.ts';
import { resolveCustomer } from '../customers/link.ts';
import { Booking, PassengerInput, takesSeat } from '../bookings/model.ts';
import { moveEnquiry } from '../enquiries/enquiries.ts';
import { enquiryName, type EnquiryRow, loadEnquiry } from '../enquiries/model.ts';
import { infantsTakeSeatsOf } from '../settings/settings.ts';
import { conflict, Day, Id } from '../shared.ts';
import { resolveCompany } from '../suppliers/company.ts';
import { assertAccepted, finishPlan, PLAN_PERMISSIONS } from './handoff.ts';
import { bookingForQuote, loadQuotation, quotationRef, type QuotationRow } from './model.ts';
import { say } from '#/sentences.ts';

/** A traveller's name, if known yet: it can be added on the booking later. */
const Traveller = PassengerInput.pick({ firstName: true, lastName: true });

/** The passenger types in the quotation's order: its adults, then children, then infants. */
const typesOf = (quotation: QuotationRow) => [
  ...Array.from({ length: quotation.adults }, () => 'adult' as const),
  ...Array.from({ length: quotation.children }, () => 'child' as const),
  ...Array.from({ length: quotation.infants }, () => 'infant' as const),
];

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

interface Booked {
  quotationId: string;
  enquiry: EnquiryRow;
  passengers: z.infer<typeof CreateInput>['passengers'];
  people: BookingPeople;
  agency: { primaryName: string } | null;
  input: { startDate: string; reviewToken?: string };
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
  const again = await bookingForQuote(tx, locked.id);

  if (again) return again;

  assertAccepted(locked);

  // The review names the current customer, accepted version, dates and seat policy.
  const currentEnquiry = await loadEnquiry(tx, locked.enquiryId, true);

  if (
    currentEnquiry.customerId !== enquiry.customerId ||
    currentEnquiry.companyId !== enquiry.companyId ||
    (booked.input.reviewToken &&
      booked.input.reviewToken !==
        (await planReviewToken(tx, locked, currentEnquiry, booked.input.startDate)))
  )
    throw conflict('The departure plan changed. Review it again before confirming');

  const trip = await tailorMade(tx, member, currentEnquiry, locked);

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

  await finishPlan(tx, member, locked, currentEnquiry, booking, departure);
  await recordBooked(tx, member, enquiry, locked, {
    bookingId: booking.id,
    number: booking.number,
    tourId: trip.tour.id,
    departureId: departure.id,
  });
  await moveEnquiry(tx, member, currentEnquiry, 'booked');

  return booking;
};

/**
 * Books an accepted quotation: a tailor-made tour from its programme, a private departure on the
 * chosen date and a booking at the agreed price, all in one transaction. A repeat returns the
 * booking it made, so a retried request never books twice.
 */
const convert = callsCore(...PLAN_PERMISSIONS)
  .route({
    summary:
      'Confirm a reviewed FIT plan once: private itinerary, departure closed to sales, quoted costs and one booking at the agreed price',
  })
  .input(
    z.object({
      quotationId: Id,
      startDate: Day,
      reviewToken: ContentToken.optional(),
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
        booked: await bookingForQuote(tx, row.id),
      };
    });

    if (booked) return booked;

    assertAccepted(quotation);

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
