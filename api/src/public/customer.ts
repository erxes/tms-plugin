import { ORPCError } from '@orpc/server';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import { bookedBy } from '#/modules/bookings/bookings.ts';
import { IdempotencyKey } from '#/modules/bookings/holds.ts';
import { activePortalForRecovery } from '#/modules/bookings/recovery.ts';
import { customerCopy, resolveCustomer } from '#/modules/customers/link.ts';
import { Id, Text } from '#/modules/shared.ts';
import { entriesWhere, WaitlistEntry } from '#/modules/waitlist/model.ts';
import { joinWaitlist, leaveWaitlist } from '#/modules/waitlist/waitlist.ts';
import { ownBy } from './access.ts';
import { bookingOfKey, RecoveryCode, revokeKeys } from '#/modules/bookings/guestKeys.ts';
import { offeredOne } from './catalog.ts';
import { LanguageQuery } from './localize.ts';
import { keyed } from './order.ts';
import {
  BookingNumber,
  checkedChoice,
  OnlinePayment,
  Part,
  PayChoice,
  payPart,
} from './payments.ts';
import { TravellerBooking, TravellerDetail, travellerDetail } from './shown.ts';
import { base, mine, type Traveller } from './traveller.ts';
import { meCancellationRoutes } from './meCancellation.ts';
import { mePaymentRoutes } from './mePayments.ts';
import { meReceiptRoutes } from './meReceipts.ts';
import { meTravellerRoutes } from './meTravellers.ts';

/** The `/me` routes' address before 2026-11-23, with the traveller's token alone. */
export const CUSTOMER_PREFIX = '/customer';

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

const list = base
  .route({
    method: 'GET',
    path: '/me/bookings',
    summary:
      'The traveller’s bookings made on this website or by the office for them, newest first (up to 200)',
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
  .input(z.object({ number: BookingNumber }).extend(LanguageQuery.shape))
  .output(TravellerDetail)
  .handler(({ input, context }) =>
    withOrg(context.customer.orgId, async (tx) =>
      travellerDetail(tx, context.member, await mine(tx, context, input.number), input.language),
    ),
  );

const pay = base
  .route({
    method: 'POST',
    path: '/me/bookings/{number}/payments',
    summary: 'Pay the deposit or the rest of one of their bookings online',
    tags: ['Payments'],
  })
  .input(z.object({ number: BookingNumber, part: Part, ...PayChoice.shape }))
  .output(OnlinePayment)
  .handler(async ({ input: { number, part, ...choice }, context }) => {
    if (!context.member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
    }

    const id = await withOrg(context.customer.orgId, (tx) => mine(tx, context, number));

    return payPart(context.member, id, part, await checkedChoice(context.caller, choice));
  });

const unavailableKey = () =>
  new ORPCError('NOT_FOUND', { message: 'No booking opens with that key' });

/**
 * A guest booking becomes the signed-in traveller's: they hold its guest key, and it was booked on
 * the channel they signed in to. The key stops working; the booking now shows under `/me`.
 */
const claim = base
  .route({
    method: 'POST',
    path: '/me/bookings/claim',
    summary:
      'Add a booking to the signed-in traveller’s account with its guest key or office recovery code in X-Booking-Key',
    tags: ['Bookings'],
  })
  .output(TravellerDetail)
  .handler(({ context }) => {
    if (!context.member.canChange()) {
      throw new ORPCError('FORBIDDEN', { message: 'Read-only: this plugin left the plan' });
    }

    const { customer, channelId, guestKey, caller } = context;
    const isRecovery = RecoveryCode.safeParse(guestKey).success;

    return withOrg(customer.orgId, async (tx) => {
      const ofKey = await bookingOfKey(tx, guestKey, customer);

      if (ofKey?.channelId !== channelId) throw unavailableKey();

      const [booking] = await tx
        .select({ number: bookings.number, ownerCustomerId: bookings.ownerCustomerId })
        .from(bookings)
        .where(and(eq(bookings.id, ofKey.bookingId), eq(bookings.channelId, channelId)))
        .for('update');

      if (!booking || (await activePortalForRecovery(tx, channelId)) !== caller.portalId)
        throw unavailableKey();

      if (booking.ownerCustomerId && booking.ownerCustomerId !== customer.customerId) {
        if (isRecovery) throw unavailableKey();

        throw new ORPCError('CONFLICT', { message: 'This booking is already in another account' });
      }

      if (!(await bookingOfKey(tx, guestKey, customer))) throw unavailableKey();

      const { customerId } = customer;

      // A claim racing this one waited on the lock above and finds the booking already owned:
      // only the claim that made it the traveller's is audited.
      if (await ownBy(tx, ofKey.bookingId, customerId)) {
        await recordAudit(tx, {
          orgId: customer.orgId,
          userId: null,
          action: ofKey.recovery ? 'tms.booking.recovered' : 'tms.booking.claimed',
          targetType: 'booking',
          targetId: ofKey.bookingId,
          targetLabel: booking.number,
          changes: { ownerCustomerId: [null, customerId] },
          metadata: { customerId, portalId: caller.portalId, channelId },
        });
      }

      await revokeKeys(tx, { bookingId: ofKey.bookingId }, 'claimed');

      return travellerDetail(tx, context.member, ofKey.bookingId);
    }).catch(async (error: unknown) => {
      if (isRecovery && error instanceof ORPCError && error.code === 'NOT_FOUND') {
        // Audit the signed-in caller on their own channel, without identifying any booking or code.
        await withOrg(customer.orgId, (tx) =>
          recordAudit(tx, {
            orgId: customer.orgId,
            userId: null,
            action: 'tms.booking.recovery_rejected',
            targetType: 'channel',
            targetId: channelId,
            metadata: { customerId: customer.customerId, portalId: caller.portalId },
          }),
        );
      }

      throw error;
    });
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
  .handler(async ({ input, context: { customer, channelId, member } }) => {
    const traveller = await resolveCustomer(customer.orgId, { customerId: customer.customerId });

    return withOrg(customer.orgId, async (tx) => {
      await offeredOne(tx, channelId, input.departureId);

      return joinWaitlist(tx, member, traveller, {
        ...input,
        channelId,
        idempotencyKey: keyed(channelId, input.idempotencyKey),
      });
    });
  });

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
  bookings: {
    list,
    get,
    pay,
    claim,
    ...mePaymentRoutes,
    ...meReceiptRoutes,
    ...meCancellationRoutes,
    ...meTravellerRoutes,
  },
  waitlist: { join, list: waiting, get: entry, leave },
};
