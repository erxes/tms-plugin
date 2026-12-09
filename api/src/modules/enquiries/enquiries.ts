import type { Customer } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { changedFields, publishEvent, recordAudit } from '#/db/outbox.ts';
import { TOUR_MARKETS } from '#/db/schema/catalog.ts';
import type { ENQUIRY_STATUSES } from '#/db/schema/sales.ts';
import { enquiries } from '#/db/schema/sales.ts';
import { callsCore, writes } from '#/orpc.ts';
import { linkCustomer, resolveCustomer, splitName } from '../customers/link.ts';
import { conflict, Currency, Day, found, Id, Money, refuse, Short, Tags, Text } from '../shared.ts';
import { resolveCompany } from '../suppliers/company.ts';
import { loadTour } from '../tours/tours.ts';
import { Enquiry, enquiryColumns, enquiryName, type EnquiryRow, loadEnquiry } from './model.ts';
import { type Sentence, say } from '#/sentences.ts';

const Count = z.int().min(0).max(500);

/** What a member types about the trip; the customer is given once, when the enquiry is taken. */
const TRIP = {
  market: z.enum(TOUR_MARKETS),
  destinations: Tags,
  travelFrom: Day.nullable(),
  travelUntil: Day.nullable(),
  flexibleDates: z.boolean(),
  durationDays: z.int().min(1).max(365).nullable(),
  adults: Count,
  children: Count,
  infants: Count,
  accommodation: Short,
  transport: Short,
  guideNeeded: z.boolean(),
  guideLanguages: Tags,
  budget: Money.nullable(),
  budgetCurrency: Currency.nullable(),
  specialRequests: Text,
  tourId: Id.nullable(),
  assignedTo: Short.nullable(),
  notes: Text,
};

/** A new enquiry: what isn't typed starts empty. An edit changes only the fields it sends. */
const NewTrip = z.object({
  ...TRIP,
  destinations: TRIP.destinations.default([]),
  travelFrom: TRIP.travelFrom.default(null),
  travelUntil: TRIP.travelUntil.default(null),
  flexibleDates: TRIP.flexibleDates.default(false),
  durationDays: TRIP.durationDays.default(null),
  adults: TRIP.adults.default(1),
  children: TRIP.children.default(0),
  infants: TRIP.infants.default(0),
  accommodation: TRIP.accommodation.default(''),
  transport: TRIP.transport.default(''),
  guideNeeded: TRIP.guideNeeded.default(false),
  guideLanguages: TRIP.guideLanguages.default([]),
  budget: TRIP.budget.default(null),
  budgetCurrency: TRIP.budgetCurrency.default(null),
  specialRequests: TRIP.specialRequests.default(''),
  tourId: TRIP.tourId.default(null),
  assignedTo: TRIP.assignedTo.default(null),
  notes: TRIP.notes.default(''),
});

/** The rules a trip keeps whichever fields an edit sends. */
const checkTrip = (trip: Pick<EnquiryRow, keyof typeof TRIP>) => {
  if (trip.adults + trip.children + trip.infants < 1) {
    throw conflict('An enquiry is for at least one traveller');
  }

  if (trip.travelFrom && trip.travelUntil && trip.travelUntil < trip.travelFrom) {
    throw conflict('The trip ends on or after it starts');
  }

  if (trip.budget !== null && !trip.budgetCurrency) {
    throw conflict('Give the budget a currency');
  }
};

export const lockEnquiryNumber = (tx: Tx) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('tms:enquiry-number'))`);

const nextNumber = async (tx: Tx) => {
  const [row] = await tx
    .select({ last: sql<number>`coalesce(max(${enquiries.number}), 0)`.mapWith(Number) })
    .from(enquiries);

  return (row?.last ?? 0) + 1;
};

const announce = (
  tx: Tx,
  member: PluginMember,
  enquiry: EnquiryRow,
  type: 'tms.enquiry.created' | 'tms.enquiry.updated',
  changed: string[] = [],
) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type,
    entityType: 'enquiry',
    entityId: enquiry.id,
    customerId: enquiry.customerId,
    companyId: enquiry.companyId,
    payload: {
      enquiryId: enquiry.id,
      enquiryNumber: enquiry.number,
      status: enquiry.status,
      market: enquiry.market,
      changed,
    },
    summary: say(type === 'tms.enquiry.created' ? 'enquiryReceived' : 'enquiryChanged', {
      enquiry: enquiryName(enquiry),
    }),
    actorUserId: member.userId,
  });

/** Saves a new enquiry and publishes the same intake event for every source. */
export const saveEnquiry = async (
  tx: Tx,
  member: PluginMember,
  customer: Customer,
  trip: Omit<typeof enquiries.$inferInsert, 'orgId' | 'number' | 'customerId' | 'createdBy'>,
) => {
  await linkCustomer(tx, member.orgId, customer);

  const [saved] = await tx
    .insert(enquiries)
    .values({
      ...trip,
      orgId: member.orgId,
      number: await nextNumber(tx),
      customerId: customer.id,
      createdBy: member.userId,
    })
    .returning(enquiryColumns);

  const enquiry = found(saved, 'The enquiry was not saved');

  await announce(tx, member, enquiry, 'tms.enquiry.created');

  return enquiry;
};

const create = callsCore(PERMISSIONS.enquiryManage)
  .route({
    summary:
      'Take an enquiry for a tailor-made trip from an existing core customer, or find or add the contact in core',
  })
  .input(
    NewTrip.extend({
      /** An existing core customer; without one, the contact is found or added in core. */
      customerId: Id.nullable().default(null),
      contactName: Short.default(''),
      contactPhone: Short.default(''),
      contactEmail: z.union([z.email(), z.literal('')]).default(''),
      /** The agency the request came through, found or added in core by its name. */
      agencyName: Short.default(''),
    }),
  )
  .output(Enquiry)
  .handler(async ({ input, context: { member } }) => {
    const { customerId, contactName, contactPhone, contactEmail, agencyName, ...trip } = input;

    checkTrip(trip);

    if (!customerId && !contactName && !contactPhone && !contactEmail) {
      throw refuse('BAD_REQUEST', 'Give the customer: pick one, or type a name, phone or email');
    }

    const customer = await resolveCustomer(
      member.orgId,
      customerId
        ? { customerId }
        : { ...splitName(contactName), phone: contactPhone, email: contactEmail },
    );

    const agency = agencyName ? await resolveCompany(member.orgId, { name: agencyName }) : null;

    return withOrg(member.orgId, async (tx) => {
      if (trip.tourId) await loadTour(tx, trip.tourId);

      await lockEnquiryNumber(tx);

      return saveEnquiry(tx, member, customer, {
        ...trip,
        companyId: agency?.id ?? null,
        contactName: [customer.firstName, customer.lastName].filter(Boolean).join(' '),
      });
    });
  });

const update = writes(PERMISSIONS.enquiryManage)
  .route({
    summary:
      "Change an enquiry's contact, travellers, dates, destinations, wishes, budget, owner or notes",
  })
  .input(z.object(TRIP).partial().extend({ id: Id }))
  .output(Enquiry)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const current = await loadEnquiry(tx, id, true);

    checkTrip({ ...current, ...fields });

    if (fields.tourId) await loadTour(tx, fields.tourId);

    const [saved] = await tx
      .update(enquiries)
      .set(fields)
      .where(eq(enquiries.id, id))
      .returning(enquiryColumns);

    const enquiry = found(saved, 'No such enquiry');
    const changed = changedFields(current, fields);

    if (changed.length) await announce(tx, member, enquiry, 'tms.enquiry.updated', changed);

    return enquiry;
  });

/**
 * The moves a member makes; quoted, accepted and booked follow the enquiry's quotations. A lost
 * enquiry names why, and comes back to work when reopened.
 */
const MOVES: Record<'in_progress' | 'lost', readonly (typeof ENQUIRY_STATUSES)[number][]> = {
  in_progress: ['new', 'lost'],
  lost: ['new', 'in_progress', 'quoted'],
};

/** What each move says on the timeline, in a sentence core shows in the member's language. */
const MOVED = {
  new: 'enquiryNew',
  in_progress: 'enquiryInProgress',
  quoted: 'enquiryQuoted',
  accepted: 'enquiryAccepted',
  booked: 'enquiryBooked',
  lost: 'enquiryLost',
} as const satisfies Record<(typeof ENQUIRY_STATUSES)[number], Sentence>;

export const moveEnquiry = async (
  tx: Tx,
  member: PluginMember,
  enquiry: EnquiryRow,
  status: EnquiryRow['status'],
  reason = '',
) => {
  if (enquiry.status === status) return enquiry;

  const [saved] = await tx
    .update(enquiries)
    .set({ status, lostReason: status === 'lost' ? reason : '' })
    .where(eq(enquiries.id, enquiry.id))
    .returning(enquiryColumns);

  const moved = found(saved, 'No such enquiry');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.enquiry.status_changed',
    entityType: 'enquiry',
    entityId: moved.id,
    customerId: moved.customerId,
    payload: {
      enquiryId: moved.id,
      enquiryNumber: moved.number,
      status,
      from: enquiry.status,
      reason,
    },
    summary: say(MOVED[status], { enquiry: enquiryName(moved), reason: reason || '—' }),
    actorUserId: member.userId,
  });
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'tms.enquiry.status_changed',
    targetType: 'tms.enquiry',
    targetId: moved.id,
    targetLabel: enquiryName(moved),
    changes: { status: { from: enquiry.status, to: status }, reason },
  });

  return moved;
};

const setStatus = writes(PERMISSIONS.enquiryManage)
  .route({
    summary:
      'Move an enquiry to in progress, or mark it lost with a reason; quoting, accepting and booking move it themselves',
  })
  .input(z.object({ id: Id, status: z.enum(['in_progress', 'lost']), reason: Short.default('') }))
  .output(Enquiry)
  .handler(async ({ input, context: { tx, member } }) => {
    const enquiry = await loadEnquiry(tx, input.id, true);

    if (!MOVES[input.status].includes(enquiry.status)) {
      throw conflict(
        'This enquiry is {{status}}: it can’t be moved there',
        { status: enquiry.status },
        { status: enquiry.status, to: input.status },
      );
    }

    if (input.status === 'lost' && !input.reason) throw conflict('Say why the enquiry was lost');

    return moveEnquiry(tx, member, enquiry, input.status, input.reason);
  });

export const enquiryChanges = { create, update, setStatus };
