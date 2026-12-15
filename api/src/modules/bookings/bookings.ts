import type { Customer } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, desc, eq, getTableColumns, isNull, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { changedFields, publishEvent } from '#/db/outbox.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { BOOKING_STATUSES, bookings, passengers, payments } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { cancellationRequests } from '#/db/schema/requests.ts';
import { callsCore, reads } from '#/orpc.ts';
import { TakenAddon, takenOf } from '../addons/model.ts';
import { linkCustomer, resolveCustomer, splitName } from '../customers/link.ts';
import {
  conflict,
  found,
  Id,
  listQuery,
  Money,
  Page,
  pageOf,
  refuse,
  searchSql,
  Short,
  sortedKeyset,
  Text,
} from '../shared.ts';
import { isLive, loadHold } from './holds.ts';
import { refundDue } from './refunds.ts';
import {
  Booking,
  type BookingRow,
  bookingColumns,
  isOpen,
  lockBooking,
  Passenger,
  passengersOf,
  reprice,
  visible,
} from './model.ts';
import { bookedTourName } from '../tours/revisions.ts';
import { sayChanged } from '#/sentences.ts';
import { overdueAmount, PaymentDue, scheduleOf } from './schedule.ts';

const { orgId, ...paymentColumns } = getTableColumns(payments);

const Payment = createSelectSchema(payments).omit({ orgId: true });

export const Listed = Booking.extend({
  customerName: z.string(),
  customerPhone: z.string(),
  customerEmail: z.string(),
  tourName: z.string(),
  departureCode: z.string(),
  startDate: z.string(),
  channelName: z.string().nullable(),
  toPay: z.int(),
  /** What fell due before today and is not paid. */
  overdue: z.int(),
  refundDue: z.int(),
});

const listedColumns = {
  ...bookingColumns,
  customerName: sql<string>`case when ${customers.customerId} is null then coalesce(${bookings.typedName}, '') else trim(concat(${customers.firstName}, ' ', ${customers.lastName})) end`,
  customerPhone: sql<string>`coalesce(${customers.phone}, ${bookings.typedPhone}, '')`,
  customerEmail: sql<string>`coalesce(${customers.email}, ${bookings.typedEmail}, '')`,
  // As sold: later revisions of the tour never change a booking's name for it.
  tourName: bookedTourName,
  departureCode: departures.code,
  startDate: departures.startDate,
  channelName: channels.name,
  overdue: overdueAmount,
};

const withAmounts = <T extends BookingRow & { startDate: string }>(row: T) => ({
  ...row,
  toPay:
    row.status === 'cancelled'
      ? 0
      : Math.max(row.totalAmount - row.paidAmount + row.refundedAmount, 0),
  refundDue: refundDue(row, row.startDate),
});

const selectListed = (tx: Tx) =>
  tx
    .select(listedColumns)
    .from(bookings)
    .innerJoin(tours, eq(tours.id, bookings.tourId))
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .leftJoin(channels, eq(channels.id, bookings.channelId))
    .leftJoin(customers, eq(customers.customerId, bookings.customerId));

/**
 * A traveller's own online: on the channel they signed in to, the ones they own (booked signed in,
 * or claimed with the guest key); and the ones the office booked for them (no channel). A
 * channel's booking that only matches their email is not theirs (docs/browser-booking-access.md).
 */
export const ownedOnline = (customerId: string, channelId: string) =>
  or(
    and(eq(bookings.channelId, channelId), eq(bookings.ownerCustomerId, customerId)),
    and(isNull(bookings.channelId), eq(bookings.customerId, customerId)),
  );

/** A traveller's own online, newest first. */
export const bookedBy = async (tx: Tx, customerId: string, channelId: string) =>
  (
    await selectListed(tx)
      .where(ownedOnline(customerId, channelId))
      .orderBy(desc(bookings.createdAt), desc(bookings.id))
      .limit(200)
  ).map(withAmounts);

/** Whether the booking's traveller asked to cancel it and the office has not decided yet. */
const cancellationRequested = sql<boolean>`exists (select 1 from ${cancellationRequests} where ${cancellationRequests.bookingId} = ${bookings.id} and ${cancellationRequests.status} = 'pending')`;

const onBooking = (customerId: string) =>
  or(
    eq(bookings.customerId, customerId),
    sql`exists (select 1 from ${passengers} where ${passengers.bookingId} = ${bookings.id} and ${passengers.customerId} = ${customerId})`,
  );

export const BOOKING_FILTER = {
  'subject.number': { type: 'text', expr: bookings.number },
  'subject.customerId': { type: 'customer', expr: bookings.customerId, label: 'Customer' },
  'subject.customerName': { type: 'text', expr: listedColumns.customerName },
  'subject.status': { type: 'select', expr: bookings.status },
  'subject.channel': { type: 'select', expr: bookings.channel },
  'subject.channelName': { type: 'text', expr: channels.name },
  'subject.agentName': { type: 'text', expr: bookings.agentName },
  'subject.tourName': { type: 'text', expr: tours.name },
  'subject.departureCode': { type: 'text', expr: departures.code },
  'subject.startDate': { type: 'date', expr: departures.startDate, dateOnly: true },
  'subject.createdAt': { type: 'date', expr: bookings.createdAt },
  'subject.createdBy': { type: 'member', expr: bookings.createdBy },
  'subject.overdue': { type: 'number', expr: overdueAmount },
  'subject.cancellationRequested': { type: 'boolean', expr: cancellationRequested },
} satisfies FilterFields;

export const BOOKING_SORTABLE = ['name', 'total', 'createdAt'] as const;

const BOOKING_SORTS = {
  name: bookings.number,
  total: bookings.totalAmount,
  createdAt: bookings.createdAt,
} satisfies Record<(typeof BOOKING_SORTABLE)[number], AnyColumn>;

const list = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      'List bookings with customer, tour and departure, amount to pay and refund due, searched, filtered, sorted and by channel',
  })
  .input(
    Page.extend({
      ...listQuery(BOOKING_SORTABLE),
      status: z.enum(BOOKING_STATUSES).optional(),
      departureId: Id.optional(),
      customerId: Id.optional(),
      channelId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      bookings,
      bookings.id,
      BOOKING_SORTS,
      input.sort,
      { keys: [bookings.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await selectListed(tx)
      .where(
        and(
          searchSql(
            input.search,
            bookings.number,
            sql`concat(${customers.firstName}, ' ', ${customers.lastName})`,
            customers.email,
            customers.phone,
            bookings.typedName,
          ),
          compileFilter(BOOKING_FILTER, input.filter, { me: member.userId }),
          input.status ? eq(bookings.status, input.status) : undefined,
          input.departureId ? eq(bookings.departureId, input.departureId) : undefined,
          input.customerId ? onBooking(input.customerId) : undefined,
          input.channelId ? eq(bookings.channelId, input.channelId) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows.map(withAmounts), input.limit);
  });

export const Detail = Listed.extend({
  passengers: z.array(Passenger),
  addons: z.array(TakenAddon),
  payments: z.array(Payment),
  schedule: z.array(PaymentDue),
  holdExpiresAt: z.date().nullable(),
});

export const bookingDetail = async (tx: Tx, member: PluginMember, id: string) => {
  const [row] = await selectListed(tx).where(eq(bookings.id, id));

  const booking = withAmounts(found(row, 'No such booking'));
  const hold = booking.holdId ? await loadHold(tx, booking.holdId) : null;

  return {
    ...booking,
    passengers: (await passengersOf(tx, booking.id)).map(visible(member)),
    addons: await takenOf(tx, booking.id),
    payments: await tx
      .select(paymentColumns)
      .from(payments)
      .where(eq(payments.bookingId, booking.id))
      .orderBy(desc(payments.createdAt)),
    schedule: await scheduleOf(tx, booking),
    holdExpiresAt: hold && isLive(hold) ? hold.expiresAt : null,
  };
};

const get = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      'Get one booking with its passengers, add-ons, payments, payment schedule and live hold expiry',
  })
  .input(z.object({ id: Id }))
  .output(Detail)
  .handler(async ({ input, context: { tx, member } }) => bookingDetail(tx, member, input.id));

export const Changes = z.object({
  id: Id,
  customerId: Id.optional(),
  contactName: Short.optional(),
  contactEmail: z.union([z.email(), z.literal('')]).optional(),
  contactPhone: Short.optional(),
  agentName: Short.optional(),
  externalReference: Short.nullable().optional(),
  notes: Text.optional(),
  /** Before confirmation only; needs the discount permission. */
  discount: Money.optional(),
});

type Changes = z.infer<typeof Changes>;

export const resolveBooker = (orgOf: string, input: Changes) => {
  if (input.customerId) return resolveCustomer(orgOf, { customerId: input.customerId });

  if (input.contactName || input.contactEmail || input.contactPhone) {
    return resolveCustomer(orgOf, {
      ...splitName(input.contactName ?? ''),
      phone: input.contactPhone,
      email: input.contactEmail,
    });
  }

  return undefined;
};

export const updateBooking = async (
  tx: Tx,
  member: PluginMember,
  { id, discount, agentName, externalReference, notes }: Changes,
  booker: Customer | undefined,
) => {
  const booking = await lockBooking(tx, id);

  if (booker) await linkCustomer(tx, member.orgId, booker);

  await tx
    .update(bookings)
    .set({
      customerId: booker?.id,
      customerDeletedAt: booker ? null : undefined,
      agentName,
      externalReference,
      notes,
      updatedAt: new Date(),
    })
    .where(eq(bookings.id, id));

  if (discount !== undefined && discount !== booking.price.discount) {
    if (!member.can(PERMISSIONS.priceOverride)) {
      throw refuse('FORBIDDEN', 'You need the {{action}} permission to give a discount', {
        action: PERMISSIONS.priceOverride,
      });
    }

    if (!isOpen(booking)) throw conflict('A confirmed booking keeps its price');

    const [departure] = await tx
      .select({ startDate: departures.startDate })
      .from(departures)
      .where(eq(departures.id, booking.departureId));

    await reprice(
      tx,
      { ...booking, price: { ...booking.price, discount } },
      found(departure, 'No such departure').startDate,
    );
  }

  const changed = [
    ...(booker && booker.id !== booking.customerId ? ['booker'] : []),
    ...changedFields(booking, { agentName, externalReference, notes }),
    ...(discount !== undefined && discount !== booking.price.discount ? ['discount'] : []),
  ];

  if (changed.length) {
    await publishEvent(tx, {
      orgId: member.orgId,
      type: 'tms.booking.updated',
      entityType: 'booking',
      entityId: id,
      customerId: booker?.id ?? booking.customerId,
      payload: { bookingId: id, number: booking.number, changed },
      summary: sayChanged(changed, booking.number),
      actorUserId: member.userId,
    });
  }

  return found(
    (await tx.select(bookingColumns).from(bookings).where(eq(bookings.id, id)))[0],
    'No such booking',
  );
};

const update = callsCore(PERMISSIONS.bookingManage)
  .route({
    summary:
      "Change a booking's booker, agent, reference, notes or discount (minor units); a new discount reprices it",
  })
  .input(Changes)
  .output(Booking)
  .handler(async ({ input, context: { member } }) => {
    const booker = await resolveBooker(member.orgId, input);

    return withOrg(member.orgId, (tx) => updateBooking(tx, member, input, booker));
  });

export const bookingProcedures = { list, get, update };
