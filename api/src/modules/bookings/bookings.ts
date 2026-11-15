import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, getTableColumns, ilike, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { BOOKING_STATUSES, bookings, payments } from '#/db/schema/bookings.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, escapeLike, found, Id, Money, Page, pageOf, Short, Text } from '../shared.ts';
import { isLive, loadHold } from './holds.ts';
import {
  Booking,
  bookingColumns,
  isOpen,
  lockBooking,
  Passenger,
  passengersOf,
  reprice,
  visible,
} from './model.ts';

const { orgId, ...paymentColumns } = getTableColumns(payments);

const Payment = createSelectSchema(payments).omit({ orgId: true });

const Listed = Booking.extend({
  tourName: z.string(),
  departureCode: z.string(),
  startDate: z.string(),
});

const list = reads(PERMISSIONS.bookingView)
  .input(
    Page.extend({
      search: Short.optional(),
      status: z.enum(BOOKING_STATUSES).optional(),
      departureId: Id.optional(),
      customerId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Listed), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const pattern = input.search ? `%${escapeLike(input.search)}%` : undefined;

    const rows = await tx
      .select({
        ...bookingColumns,
        tourName: tours.name,
        departureCode: departures.code,
        startDate: departures.startDate,
      })
      .from(bookings)
      .innerJoin(tours, eq(tours.id, bookings.tourId))
      .innerJoin(departures, eq(departures.id, bookings.departureId))
      .where(
        and(
          pattern
            ? or(
                ilike(bookings.number, pattern),
                ilike(bookings.contactName, pattern),
                ilike(bookings.contactEmail, pattern),
              )
            : undefined,
          input.status ? eq(bookings.status, input.status) : undefined,
          input.departureId ? eq(bookings.departureId, input.departureId) : undefined,
          input.customerId ? eq(bookings.customerId, input.customerId) : undefined,
          input.cursor
            ? sql`(${bookings.createdAt}, ${bookings.id}) < (select created_at, id from ${bookings} where id = ${input.cursor})`
            : undefined,
        ),
      )
      .orderBy(desc(bookings.createdAt), desc(bookings.id))
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

export const Detail = Listed.extend({
  passengers: z.array(Passenger),
  payments: z.array(Payment),
  holdExpiresAt: z.date().nullable(),
});

export const bookingDetail = async (tx: Tx, member: PluginMember, id: string) => {
  const [row] = await tx
    .select({
      ...bookingColumns,
      tourName: tours.name,
      departureCode: departures.code,
      startDate: departures.startDate,
    })
    .from(bookings)
    .innerJoin(tours, eq(tours.id, bookings.tourId))
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .where(eq(bookings.id, id));

  const booking = found(row, 'No such booking');
  const hold = booking.holdId ? await loadHold(tx, booking.holdId) : null;

  return {
    ...booking,
    passengers: (await passengersOf(tx, booking.id)).map(visible(member)),
    payments: await tx
      .select(paymentColumns)
      .from(payments)
      .where(eq(payments.bookingId, booking.id))
      .orderBy(desc(payments.createdAt)),
    holdExpiresAt: hold && isLive(hold) ? hold.expiresAt : null,
  };
};

const get = reads(PERMISSIONS.bookingView)
  .input(z.object({ id: Id }))
  .output(Detail)
  .handler(async ({ input, context: { tx, member } }) => bookingDetail(tx, member, input.id));

export const Changes = z.object({
  id: Id,
  customerId: Id.nullable().optional(),
  contactName: Short.optional(),
  contactEmail: z.union([z.email(), z.literal('')]).optional(),
  contactPhone: Short.optional(),
  agentName: Short.optional(),
  depositAmount: Money.optional(),
  externalReference: Short.nullable().optional(),
  notes: Text.optional(),
  /** Before confirmation only; needs the discount permission. */
  discount: Money.optional(),
});

export const updateBooking = async (
  tx: Tx,
  member: PluginMember,
  { id, discount, ...fields }: z.infer<typeof Changes>,
) => {
  const booking = await lockBooking(tx, id);

  if (fields.depositAmount !== undefined && fields.depositAmount > booking.totalAmount) {
    throw conflict('The deposit is more than the total');
  }

  await tx.update(bookings).set(fields).where(eq(bookings.id, id));

  if (discount !== undefined && discount !== booking.price.discount) {
    if (!member.can(PERMISSIONS.priceOverride)) {
      throw new ORPCError('FORBIDDEN', {
        message: `You need the ${PERMISSIONS.priceOverride} permission to give a discount`,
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

  return found(
    (await tx.select(bookingColumns).from(bookings).where(eq(bookings.id, id)))[0],
    'No such booking',
  );
};

const update = writes(PERMISSIONS.bookingManage)
  .input(Changes)
  .output(Booking)
  .handler(async ({ input, context: { tx, member } }) => updateBooking(tx, member, input));

export const bookingProcedures = { list, get, update };
