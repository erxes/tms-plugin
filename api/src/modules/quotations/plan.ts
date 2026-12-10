import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { addDays } from '#/lib/days.ts';
import { reads, writes } from '#/orpc.ts';
import { Booking, passengersOf, seatsTakenBy } from '../bookings/model.ts';
import { type EnquiryRow, loadEnquiry } from '../enquiries/model.ts';
import { readinessOf } from '../operations/readiness.ts';
import { infantsTakeSeatsOf } from '../settings/settings.ts';
import { ContentToken, contentToken } from '../tours/review.ts';
import { Day, Id, Notice } from '../shared.ts';
import {
  assertAccepted,
  legacyPlanProblem,
  needsTransport,
  PLAN_PERMISSIONS,
  planExisting,
} from './handoff.ts';
import {
  bookingForQuote,
  linesOf,
  loadQuotation,
  quotationRef,
  type QuotationRow,
} from './model.ts';

const DeparturePlan = z.object({
  reference: z.string(),
  reviewToken: ContentToken.nullable(),
  state: z.enum(['new', 'existing', 'reviewed', 'blocked']),
  problem: z.string().nullable(),
  startDate: Day.nullable(),
  endDate: Day.nullable(),
  departureId: Id.nullable(),
  departureCode: z.string().nullable(),
  bookingId: Id.nullable(),
  bookedTravellers: z.int().nullable(),
  bookedSeats: z.int().nullable(),
  quotedSeats: z.int(),
  travellerNames: z.array(z.object({ id: Id, name: z.string() })),
  plannedCost: z.int().nullable(),
  plannedMargin: z.int().nullable(),
  requirements: z.array(
    z.object({
      id: Id,
      supplierId: Id,
      supplierName: z.string(),
      dayNumber: z.int().nullable(),
      description: z.string(),
      approved: z.boolean(),
    }),
  ),
  blocking: z.array(Notice),
  warnings: z.array(Notice),
});

const requirementsOf = async (tx: Tx, quote: QuotationRow, showCosts: boolean) => {
  const lines = (await linesOf(tx, quote.id)).flatMap((line) =>
    line.supplierId
      ? [
          {
            id: line.id,
            supplierId: line.supplierId,
            dayNumber: line.dayNumber,
            description: showCosts ? line.description : '',
          },
        ]
      : [],
  );

  const days = quote.days.flatMap((day, position) =>
    day.supplierId &&
    !lines.some((line) => line.dayNumber === day.dayNumber && line.supplierId === day.supplierId)
      ? [
          {
            id: `day-${position}`,
            supplierId: day.supplierId,
            dayNumber: day.dayNumber,
            description: day.title,
          },
        ]
      : [],
  );

  const requirements = [...lines, ...days];
  const ids = [...new Set(requirements.map(({ supplierId }) => supplierId))];

  if (!ids.length) return [];

  const rows = await tx
    .select({ id: suppliers.id, name: suppliers.name, status: suppliers.status })
    .from(suppliers)
    .where(inArray(suppliers.id, ids));

  const byId = new Map(rows.map((row) => [row.id, row]));

  return requirements.map((line) => ({
    ...line,
    supplierName: byId.get(line.supplierId)?.name ?? '',
    approved: byId.get(line.supplierId)?.status === 'approved',
  }));
};

export const planReviewToken = async (
  tx: Tx,
  quote: QuotationRow,
  enquiry: EnquiryRow,
  date: string,
) =>
  contentToken([
    quote.id,
    quote.version,
    date,
    enquiry.customerId,
    enquiry.companyId,
    enquiry.travelFrom,
    enquiry.travelUntil,
    enquiry.destinations,
    enquiry.accommodation,
    enquiry.transport,
    enquiry.guideNeeded,
    enquiry.guideLanguages,
    await infantsTakeSeatsOf(tx),
  ]);

const warningsOf = (
  enquiry: EnquiryRow,
  quote: QuotationRow,
  requirements: Awaited<ReturnType<typeof requirementsOf>>,
  date: { startDate: string | null; endDate: string | null },
  reviewed: boolean,
  missingTravellers: boolean,
) => {
  const { startDate, endDate } = date;

  const outsideRequestedDates =
    (startDate && enquiry.travelFrom && startDate < enquiry.travelFrom) ||
    (endDate && enquiry.travelUntil && endDate > enquiry.travelUntil);

  return [
    !startDate ? { reason: 'Choose the departure start date', params: {} } : null,
    missingTravellers
      ? { reason: 'Verify the final traveller names before departure', params: {} }
      : null,
    requirements.length
      ? { reason: 'Confirm the quoted supplier services before travel', params: {} }
      : null,
    outsideRequestedDates
      ? {
          reason: 'The planned dates fall outside the dates requested on the enquiry',
          params: {},
        }
      : null,
    !reviewed && needsTransport(enquiry, quote)
      ? { reason: 'Arrange the transport requested for this trip', params: {} }
      : null,
    !reviewed && enquiry.guideNeeded
      ? { reason: 'Arrange a guide for the languages requested on the enquiry', params: {} }
      : null,
    requirements.some((line) => !line.approved)
      ? {
          reason:
            'A supplier on the quotation is no longer approved. Verify the service before the trip',
          params: {},
        }
      : null,
  ].filter((item) => item !== null);
};

const previewDeparturePlan = reads(
  PERMISSIONS.enquiryView,
  PERMISSIONS.view,
  PERMISSIONS.bookingView,
)
  .route({
    summary:
      'Review the accepted FIT quotation, dates, supplier needs and readiness without writing',
  })
  .input(z.object({ quotationId: Id, startDate: Day.optional() }))
  .output(DeparturePlan)
  .handler(async ({ input, context: { tx, member } }) => {
    const quote = await loadQuotation(tx, input.quotationId);

    assertAccepted(quote);

    const enquiry = await loadEnquiry(tx, quote.enquiryId);
    const booking = await bookingForQuote(tx, quote.id);
    const readiness = booking ? await readinessOf(tx, booking.departureId) : null;
    const departure = readiness?.departure;
    const reviewed = Boolean(departure?.fitPlanReviewedAt);

    const problem =
      booking && departure && !reviewed
        ? await legacyPlanProblem(tx, quote, enquiry, booking, departure)
        : null;

    const startDate = departure?.startDate ?? input.startDate ?? enquiry.travelFrom;
    const duration = Math.max(1, ...quote.days.map((day) => day.dayNumber));
    const endDate = departure?.endDate ?? (startDate ? addDays(startDate, duration - 1) : null);
    const people = booking ? await passengersOf(tx, booking.id) : null;
    const showCosts = member.can(PERMISSIONS.costView);
    const requirements = await requirementsOf(tx, quote, showCosts);

    return {
      reference: quotationRef(enquiry, quote),
      reviewToken:
        startDate && !booking ? await planReviewToken(tx, quote, enquiry, startDate) : null,
      state: reviewed ? 'reviewed' : problem ? 'blocked' : booking ? 'existing' : 'new',
      problem,
      startDate,
      endDate,
      departureId: departure?.id ?? null,
      departureCode: departure?.code ?? null,
      bookingId: booking?.id ?? null,
      bookedTravellers: people?.length ?? null,
      travellerNames: (people ?? []).map(({ id, firstName, lastName }) => ({
        id,
        name: [firstName, lastName].filter(Boolean).join(' '),
      })),
      bookedSeats: people ? seatsTakenBy(people) : null,
      quotedSeats:
        quote.adults + quote.children + ((await infantsTakeSeatsOf(tx)) ? quote.infants : 0),
      plannedCost: showCosts ? quote.costTotal : null,
      plannedMargin: showCosts ? quote.sellingTotal - quote.costTotal : null,
      requirements,
      blocking: readiness?.blocking ?? [],
      warnings: [
        ...warningsOf(
          enquiry,
          quote,
          requirements,
          { startDate, endDate },
          reviewed,
          !people || people.some(({ firstName }) => !firstName),
        ),
        ...(readiness?.warnings ?? []),
      ],
    };
  });

const confirmExistingDeparturePlan = writes(...PLAN_PERMISSIONS)
  .route({
    summary:
      'Confirm the reviewed plan for the existing private departure without creating another booking',
  })
  .input(z.object({ quotationId: Id, departureId: Id, startDate: Day, endDate: Day }))
  .output(Booking)
  .handler(({ input, context: { tx, member } }) => planExisting(tx, member, input));

export const quotationPlanProcedures = { previewDeparturePlan, confirmExistingDeparturePlan };
