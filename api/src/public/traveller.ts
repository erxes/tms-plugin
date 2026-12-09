import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError, os } from '@orpc/server';
import { and } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { CUSTOMER_ACTOR } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { ownedOnline } from '#/modules/bookings/bookings.ts';
import { type Caller, outsider, type Plan } from './caller.ts';
import { numberIs } from './payments.ts';

/**
 * The signed-in traveller's own (`/me/*`): their token must come with the portal's, for the
 * same portal, and they see what they did on that channel and what the office booked for them.
 */
export const base = os
  .$context<{
    caller: Caller;
    plan: Plan;
    customer: CustomerSignIn | null;
    guestKey: string | null;
  }>()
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

/**
 * The traveller's booking with this number: made on the channel they signed in to, or by the
 * office for them (an accepted quotation's, a phone booking). Another channel's is never theirs.
 */
export const mine = async (tx: Tx, { customer, channelId }: Traveller, number: string) => {
  const [row] = await tx
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(ownedOnline(customer.customerId, channelId), numberIs(number)));

  if (!row) throw new ORPCError('NOT_FOUND', { message: 'No such booking' });

  return row.id;
};

export interface Traveller {
  customer: CustomerSignIn;
  channelId: string;
}
