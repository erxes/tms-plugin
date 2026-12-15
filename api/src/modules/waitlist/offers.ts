import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { holds } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { waitlist } from '#/db/schema/waitlist.ts';
import { inOrder } from '#/lib/sequence.ts';
import { say } from '#/sentences.ts';
import { type DepartureRow, holdExpiry, lockDeparture, seatsOf } from '../departures/capacity.ts';
import { assertChannelSells } from '../distribution/allocation.ts';
import { settingsOf } from '../settings/settings.ts';
import { found } from '../shared.ts';
import { IN_LINE, waitlistColumns, type WaitlistRow } from './model.ts';

/** Whether the departure sells new seats now, as `assertOnSale` asks. */
export const onSale = (departure: DepartureRow) =>
  departure.status === 'open' &&
  (!departure.bookingCutoff || departure.bookingCutoff.getTime() > Date.now());

/** Seats a new hold can take now: the departure's, and the entry's channel's allocation. */
export const fits = async (
  tx: Tx,
  departure: DepartureRow,
  entry: Pick<WaitlistRow, 'seats' | 'channelId'>,
) => {
  const taken = await seatsOf(tx, departure.id);

  if (entry.seats > departure.capacity - taken.confirmed - taken.held) return false;

  if (!entry.channelId) return true;

  return assertChannelSells(tx, entry.channelId, departure, entry.seats).then(
    () => true,
    (error: unknown) => {
      if (error instanceof ORPCError) return false;

      throw error;
    },
  );
};

/** Offers whose hold let its seats go before a booking took them have expired. */
const expireLapsed = (tx: Tx, departureId: string) =>
  tx
    .update(waitlist)
    .set({ status: 'expired' })
    .where(
      and(
        eq(waitlist.departureId, departureId),
        eq(waitlist.status, 'offered'),
        isNull(waitlist.bookingId),
        notExists(
          tx
            .select({ id: holds.id })
            .from(holds)
            .where(
              and(
                eq(holds.id, waitlist.holdId),
                eq(holds.status, 'active'),
                sql`${holds.expiresAt} > now()`,
              ),
            ),
        ),
      ),
    );

/**
 * Holds the entry's seats for the offer window and tells the traveller. Call it with the
 * departure locked, once `fits` said yes.
 */
export const offer = async (
  tx: Tx,
  { orgId, userId }: { orgId: string; userId: string },
  departure: DepartureRow,
  entry: WaitlistRow,
) => {
  const hours = (await settingsOf(tx, orgId)).waitlistOfferHours;

  const [saved] = await tx
    .insert(holds)
    .values({
      orgId,
      departureId: departure.id,
      channelId: entry.channelId,
      seats: entry.seats,
      expiresAt: holdExpiry(departure, hours * 60),
      createdBy: userId,
    })
    .returning({ id: holds.id, expiresAt: holds.expiresAt });

  const hold = found(saved, 'The hold was not saved');

  await tx
    .update(waitlist)
    .set({ status: 'offered', holdId: hold.id })
    .where(eq(waitlist.id, entry.id));
  await publishEvent(tx, {
    orgId,
    type: 'tms.waitlist.offered',
    entityType: 'departure',
    entityId: departure.id,
    customerId: entry.customerId,
    payload: {
      waitlistId: entry.id,
      departureId: departure.id,
      channelId: entry.channelId,
      seats: entry.seats,
      holdId: hold.id,
      expiresAt: hold.expiresAt.toISOString(),
    },
    summary: say('waitlistOffered', { departure: departure.code, count: entry.seats }),
    actorUserId: userId,
    dedupeKey: `tms.waitlist.offered:${hold.id}`,
  });

  return hold;
};

/** Offers the free seats to the first waiting entries they fit, in the order they joined. */
const offerInLine = async (tx: Tx, orgId: string, departure: DepartureRow) => {
  const waiting = await tx
    .select(waitlistColumns)
    .from(waitlist)
    .where(and(eq(waitlist.departureId, departure.id), eq(waitlist.status, 'waiting')))
    .orderBy(asc(waitlist.createdAt), asc(waitlist.id));

  let offered = 0;

  await inOrder(waiting, async (entry) => {
    if (!(await fits(tx, departure, entry))) return;

    await offer(tx, { orgId, userId: entry.createdBy }, departure, entry);
    offered += 1;
  });

  return offered;
};

const Payload = z.object({ departureId: z.string().optional() });

/**
 * The waitlist job: for one departure (when seats freed up there) or every departure with a
 * line, lets lapsed offers go and, with auto-offer on, offers the free seats. Returns how many
 * entries it offered.
 */
export const offerWaitlists = (orgId: string, payload: Record<string, unknown>) =>
  withOrg(orgId, async (tx) => {
    const { departureId } = Payload.parse(payload);
    const { waitlistAutoOffer } = await settingsOf(tx, orgId);

    const lines = await tx
      .selectDistinct({ id: waitlist.departureId })
      .from(waitlist)
      .innerJoin(departures, eq(departures.id, waitlist.departureId))
      .where(
        and(
          inArray(waitlist.status, [...IN_LINE]),
          departureId ? eq(waitlist.departureId, departureId) : undefined,
        ),
      )
      .orderBy(waitlist.departureId);

    let offered = 0;

    await inOrder(lines, async ({ id }) => {
      const departure = await lockDeparture(tx, id);

      await expireLapsed(tx, id);

      if (waitlistAutoOffer && onSale(departure)) {
        offered += await offerInLine(tx, orgId, departure);
      }
    });

    return offered;
  });
