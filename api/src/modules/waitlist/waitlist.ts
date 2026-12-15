import type { Customer } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { WAITLIST_STATUSES, waitlist } from '#/db/schema/waitlist.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { say } from '#/sentences.ts';
import { CreateInput, createBooking } from '../bookings/create.ts';
import { bookingRequest, repeatedBooking } from '../bookings/retry.ts';
import { resolvePeople } from '../bookings/people.ts';
import { IdempotencyKey, releaseHold } from '../bookings/holds.ts';
import { assertPersonalAllowed, Booking, PassengerInput } from '../bookings/model.ts';
import { assertOnSale, lockDeparture } from '../departures/capacity.ts';
import { assertChannelSells } from '../distribution/allocation.ts';
import { linkCustomer, resolveCustomer, splitName } from '../customers/link.ts';
import { conflict, found, Id, Text } from '../shared.ts';
import {
  entriesWhere,
  entryOf,
  IN_LINE,
  loadEntry,
  WaitlistEntry,
  waitlistColumns,
} from './model.ts';
import { fits, offer } from './offers.ts';

export const JoinInput = z.object({
  departureId: Id,
  /** The core customer waiting for seats. */
  customerId: Id,
  channelId: Id.nullable().default(null),
  seats: z.int().min(1).max(500),
  note: Text.default(''),
  /** A retried request with the same key returns the first entry. */
  idempotencyKey: IdempotencyKey.optional(),
});

export type JoinInput = z.infer<typeof JoinInput>;

/**
 * Puts a traveller in line for a departure that cannot sell them the seats now: the departure
 * is full, or the channel they buy through has used its allocation. A departure off sale for
 * another reason (closed, cancelled, past its cutoff) takes no waitlist.
 */
export const joinWaitlist = async (
  tx: Tx,
  member: PluginMember,
  customer: Customer,
  input: Omit<JoinInput, 'customerId'>,
) => {
  const departure = await lockDeparture(tx, input.departureId);

  if (input.idempotencyKey) {
    const [same] = await tx
      .select({ id: waitlist.id })
      .from(waitlist)
      .where(eq(waitlist.idempotencyKey, input.idempotencyKey));

    if (same) return entryOf(tx, same.id);
  }

  assertOnSale(departure);

  if (input.channelId) await assertChannelSells(tx, input.channelId, departure, 0);

  if (await fits(tx, departure, input)) {
    throw conflict('Departure {{code}} still has the seats: book them instead', {
      code: departure.code,
    });
  }

  const [waiting] = await tx
    .select({ id: waitlist.id })
    .from(waitlist)
    .where(
      and(
        eq(waitlist.departureId, departure.id),
        eq(waitlist.customerId, customer.id),
        inArray(waitlist.status, [...IN_LINE]),
      ),
    );

  if (waiting) {
    throw conflict('This traveller is already on the waitlist for {{code}}', {
      code: departure.code,
    });
  }

  await linkCustomer(tx, member.orgId, customer);

  const [saved] = await tx
    .insert(waitlist)
    .values({ ...input, customerId: customer.id, orgId: member.orgId, createdBy: member.userId })
    .returning(waitlistColumns);

  const entry = found(saved, 'The waitlist entry was not saved');

  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.waitlist.joined',
    entityType: 'departure',
    entityId: departure.id,
    customerId: entry.customerId,
    payload: {
      waitlistId: entry.id,
      departureId: departure.id,
      channelId: entry.channelId,
      seats: entry.seats,
    },
    summary: say('waitlistJoined', { departure: departure.code, count: entry.seats }),
    actorUserId: member.userId,
  });

  return entryOf(tx, entry.id);
};

/** Takes an entry out of line, releasing the seats an offer held. */
export const leaveWaitlist = async (tx: Tx, member: PluginMember, id: string) => {
  const entry = await loadEntry(tx, id);

  if (!(IN_LINE as readonly string[]).includes(entry.status)) {
    throw conflict('This entry is no longer on the waitlist');
  }

  await tx.update(waitlist).set({ status: 'removed' }).where(eq(waitlist.id, entry.id));

  if (entry.status === 'offered' && entry.holdId) await releaseHold(tx, member, entry.holdId);

  return entryOf(tx, entry.id);
};

const list = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      'List waitlist entries in the order they joined, with their place in line, by departure, customer or status',
  })
  .input(
    z.object({
      departureId: Id.optional(),
      customerId: Id.optional(),
      status: z.enum(WAITLIST_STATUSES).optional(),
    }),
  )
  .output(z.array(WaitlistEntry))
  .handler(async ({ input, context: { tx } }) => {
    const entries = await entriesWhere(
      tx,
      and(
        input.departureId ? eq(waitlist.departureId, input.departureId) : undefined,
        input.customerId ? eq(waitlist.customerId, input.customerId) : undefined,
      ),
    );

    return input.status ? entries.filter((entry) => entry.status === input.status) : entries;
  });

const StaffJoin = JoinInput.extend({
  /** A known customer, or the contact below finds or makes one. */
  customerId: Id.optional(),
  contactName: Text.default(''),
  contactPhone: Text.default(''),
  contactEmail: Text.default(''),
});

const add = callsCore(PERMISSIONS.bookingManage)
  .route({
    summary:
      'Put a customer, or the contact that finds or makes one, on the waitlist of an on-sale departure that cannot sell them the seats now; idempotent by key',
  })
  .input(StaffJoin)
  .output(WaitlistEntry)
  .handler(async ({ input, context: { member } }) => {
    const { contactName, contactPhone, contactEmail, customerId, ...join } = input;

    const customer = await resolveCustomer(member.orgId, {
      customerId,
      ...splitName(contactName),
      phone: contactPhone,
      email: contactEmail,
    });

    return withOrg(member.orgId, (tx) => joinWaitlist(tx, member, customer, join));
  });

const offerSeats = writes(PERMISSIONS.bookingManage)
  .route({
    summary:
      "Hold seats for a waiting entry for the org's offer window and tell the traveller; refused when they do not fit",
  })
  .input(z.object({ id: Id }))
  .output(WaitlistEntry)
  .handler(async ({ input, context: { tx, member } }) => {
    const entry = await loadEntry(tx, input.id);
    const departure = await lockDeparture(tx, entry.departureId);

    if (entry.status !== 'waiting') throw conflict('Only a waiting entry can be offered seats');

    assertOnSale(departure);

    if (!(await fits(tx, departure, entry))) {
      throw conflict('{{seats}} seats do not fit on {{code}} yet', {
        seats: entry.seats,
        code: departure.code,
      });
    }

    await offer(tx, member, departure, entry);

    return entryOf(tx, entry.id);
  });

const remove = writes(PERMISSIONS.bookingManage)
  .route({ summary: 'Take an entry off the waitlist; an offer gives its held seats back' })
  .input(z.object({ id: Id }))
  .output(WaitlistEntry)
  .handler(({ input, context: { tx, member } }) => leaveWaitlist(tx, member, input.id));

const ConvertInput = z.object({
  id: Id,
  passengers: z.array(PassengerInput).min(1).max(500),
  idempotencyKey: IdempotencyKey.optional(),
});

/** The booking an offered entry becomes: its customer books on the seats the offer holds. */
const offerBooking = async (orgId: string, input: z.infer<typeof ConvertInput>) =>
  withOrg(orgId, async (tx) => {
    const entry = await loadEntry(tx, input.id);

    if (!entry.holdId || !['offered', 'converted'].includes(entry.status)) {
      throw conflict('Only an entry with an open offer becomes a booking');
    }

    return CreateInput.parse({
      departureId: entry.departureId,
      customerId: entry.customerId,
      channelId: entry.channelId,
      passengers: input.passengers,
      holdId: entry.holdId,
      notes: entry.note,
      idempotencyKey: input.idempotencyKey,
    });
  });

const convert = callsCore(PERMISSIONS.bookingManage)
  .route({
    summary:
      "Book an offered entry's held seats for its customer: an on-hold booking to confirm as usual",
  })
  .input(ConvertInput)
  .output(Booking)
  .handler(async ({ input, context: { member } }) => {
    for (const passenger of input.passengers) assertPersonalAllowed(member, passenger);

    const order = await offerBooking(member.orgId, input);
    const request = bookingRequest(order, `waitlist:${input.id}`);
    const same = await repeatedBooking(member.orgId, request);

    if (same) return same;

    const people = await resolvePeople(member.orgId, order);

    return withOrg(member.orgId, (tx) =>
      createBooking(tx, member, order, people, undefined, request),
    );
  });

export const waitlistProcedures = { list, add, offer: offerSeats, remove, convert };
