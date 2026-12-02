import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { CUSTOMER_ACTOR } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import { bookedBy, bookingDetail } from '#/modules/bookings/bookings.ts';
import { IdempotencyKey } from '#/modules/bookings/holds.ts';
import { customerCopy, resolveCustomer } from '#/modules/customers/link.ts';
import { Id, Text } from '#/modules/shared.ts';
import { entriesWhere, WaitlistEntry } from '#/modules/waitlist/model.ts';
import { joinWaitlist, leaveWaitlist } from '#/modules/waitlist/waitlist.ts';
import { keyed } from './bookings.ts';
import { type Caller, outsider, type Plan } from './caller.ts';
import { offeredOne } from './catalog.ts';
import {
  BookingNumber,
  GatewayChoice,
  numberIs,
  OnlinePayment,
  Part,
  payPart,
} from './payments.ts';
import { TravellerBooking, TravellerDetail } from './shown.ts';

/** The `/me` routes' address before 2026-11-23, with the traveller's token alone. */
export const CUSTOMER_PREFIX = '/customer';

/**
 * The signed-in traveller's own (`/me/*`): their token must come with the portal's, for the
 * same portal, and they see what they did on that channel.
 */
const base = os
  .$context<{ caller: Caller; plan: Plan; customer: CustomerSignIn | null }>()
  .use(({ context: { caller, plan, customer }, next }) => {
    if (!customer) {
      throw new ORPCError('UNAUTHORIZED', { message: 'Sign in: send the traveller’s token' });
    }

    return next({
      context: {
        customer,
        channelId: caller.channelId,
        member: outsider(
          {
            userId: `${CUSTOMER_ACTOR}${customer.customerId}`,
            orgId: customer.orgId,
            role: 'customer',
            permissions: [],
          },
          plan,
        ),
      },
    });
  });

const { orgId, syncedAt, createdAt, updatedAt, ...profileColumns } = getTableColumns(customers);

const Profile = createSelectSchema(customers).omit({
  orgId: true,
  syncedAt: true,
  createdAt: true,
  updatedAt: true,
});

const NO_TRAVEL_DETAILS = {
  birthDate: null,
  nationality: '',
  documentType: '',
  documentNumber: '',
  documentExpiry: null,
  emergencyContact: '',
  dietaryRequirements: '',
};

const me = base
  .route({
    method: 'GET',
    path: '/me',
    summary: 'The signed-in traveller: name, contact and the travel details TMS keeps',
    tags: ['Profile'],
  })
  .output(Profile)
  .handler(async ({ context: { customer } }) => {
    const [kept] = await withOrg(customer.orgId, (tx) =>
      tx
        .select(profileColumns)
        .from(customers)
        .where(eq(customers.customerId, customer.customerId)),
    );

    if (kept) return kept;

    const { firstName, lastName, phone, email } = customerCopy(
      await resolveCustomer(customer.orgId, { customerId: customer.customerId }),
    );

    return {
      customerId: customer.customerId,
      firstName,
      lastName,
      phone,
      email,
      ...NO_TRAVEL_DETAILS,
    };
  });

/** The traveller's booking with this number, made on the channel they signed in to. */
const mine = async (tx: Tx, { customer, channelId }: Traveller, number: string) => {
  const [row] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.customerId, customer.customerId),
        eq(bookings.channelId, channelId),
        numberIs(number),
      ),
    );

  if (!row) throw new ORPCError('NOT_FOUND', { message: 'No such booking' });

  return row.id;
};

interface Traveller {
  customer: CustomerSignIn;
  channelId: string;
}

const list = base
  .route({
    method: 'GET',
    path: '/me/bookings',
    summary: 'The bookings the traveller made on this website, newest first (up to 200)',
    tags: ['Bookings'],
  })
  .output(z.array(TravellerBooking))
  .handler(({ context: { customer, channelId } }) =>
    withOrg(customer.orgId, (tx) => bookedBy(tx, customer.customerId, channelId)),
  );

const get = base
  .route({
    method: 'GET',
    path: '/me/bookings/{number}',
    summary: 'One of their bookings by its number, with its payments',
    tags: ['Bookings'],
  })
  .input(z.object({ number: BookingNumber }))
  .output(TravellerDetail)
  .handler(({ input, context }) =>
    withOrg(context.customer.orgId, async (tx) =>
      bookingDetail(tx, context.member, await mine(tx, context, input.number)),
    ),
  );

const pay = base
  .route({
    method: 'POST',
    path: '/me/bookings/{number}/payments',
    summary: 'Pay the deposit or the rest of one of their bookings online',
    tags: ['Payments'],
  })
  .input(z.object({ number: BookingNumber, part: Part, ...GatewayChoice.shape }))
  .output(OnlinePayment)
  .handler(async ({ input, context }) => {
    if (!context.member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
    }

    const id = await withOrg(context.customer.orgId, (tx) => mine(tx, context, input.number));

    return payPart(context.member, id, input.part, input.gatewayId);
  });

const TravellerEntry = WaitlistEntry.pick({
  id: true,
  departureId: true,
  seats: true,
  note: true,
  status: true,
  position: true,
  holdId: true,
  offerExpiresAt: true,
  bookingId: true,
  createdAt: true,
});

/** Routes that change something: a read-only organisation is refused before the input is read. */
const writable = base.use(({ context: { member }, next }) => {
  if (!member.canChange()) {
    throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
  }

  return next();
});

/** The traveller's entries on this channel, oldest first. */
const waitingOf = (tx: Tx, { customer, channelId }: Traveller) =>
  entriesWhere(
    tx,
    and(eq(waitlist.customerId, customer.customerId), eq(waitlist.channelId, channelId)),
  );

const ownEntry = async (tx: Tx, traveller: Traveller, id: string) => {
  const entry = (await waitingOf(tx, traveller)).find((row) => row.id === id);

  if (!entry) throw new ORPCError('NOT_FOUND', { message: 'No such waitlist entry' });

  return entry;
};

const join = writable
  .route({
    method: 'POST',
    path: '/me/waitlist',
    summary:
      'Wait for seats on a departure this website cannot sell them on now; freed seats are offered in order; idempotent by key',
    tags: ['Waitlist'],
  })
  .input(
    z.object({
      departureId: Id,
      seats: z.int().min(1).max(500),
      note: Text.default(''),
      idempotencyKey: IdempotencyKey.optional(),
    }),
  )
  .output(TravellerEntry)
  .handler(({ input, context: { customer, channelId, member } }) =>
    withOrg(customer.orgId, async (tx) => {
      await offeredOne(tx, channelId, input.departureId);

      return joinWaitlist(tx, member, {
        ...input,
        customerId: customer.customerId,
        channelId,
        idempotencyKey: keyed(channelId, input.idempotencyKey),
      });
    }),
  );

const waiting = base
  .route({
    method: 'GET',
    path: '/me/waitlist',
    summary:
      "The traveller's waitlist entries on this website, with their place in line and any open offer",
    tags: ['Waitlist'],
  })
  .output(z.array(TravellerEntry))
  .handler(({ context }) => withOrg(context.customer.orgId, (tx) => waitingOf(tx, context)));

const entry = base
  .route({
    method: 'GET',
    path: '/me/waitlist/{id}',
    summary:
      'One waitlist entry; an offered one names the hold to confirm with POST /capacity-holds/{id}/confirm',
    tags: ['Waitlist'],
  })
  .input(z.object({ id: Id }))
  .output(TravellerEntry)
  .handler(({ input, context }) =>
    withOrg(context.customer.orgId, (tx) => ownEntry(tx, context, input.id)),
  );

const leave = writable
  .route({
    method: 'DELETE',
    path: '/me/waitlist/{id}',
    summary: 'Leave the waitlist; an open offer gives its seats to the next in line',
    tags: ['Waitlist'],
  })
  .input(z.object({ id: Id }))
  .output(TravellerEntry)
  .handler(({ input, context }) =>
    withOrg(context.customer.orgId, async (tx) => {
      await ownEntry(tx, context, input.id);
      await leaveWaitlist(tx, context.member, input.id);

      return ownEntry(tx, context, input.id);
    }),
  );

/** `/portal/v1/me`: the signed-in traveller's profile, bookings and waitlist on this channel. */
export const meRouter = {
  me,
  bookings: { list, get, pay },
  waitlist: { join, list: waiting, get: entry, leave },
};
