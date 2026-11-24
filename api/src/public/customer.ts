import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { CUSTOMER_ACTOR } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { bookedBy, bookingDetail } from '#/modules/bookings/bookings.ts';
import { customerCopy, resolveCustomer } from '#/modules/customers/link.ts';
import { type Caller, outsider, type Plan } from './caller.ts';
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

/** `/portal/v1/me`: the signed-in traveller's profile, and their bookings on this channel. */
export const meRouter = { me, bookings: { list, get, pay } };
