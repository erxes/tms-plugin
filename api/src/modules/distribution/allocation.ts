import {
  and,
  count,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNull,
  ne,
  or,
  sql,
  sum,
} from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { channels } from '#/db/schema/catalog.ts';
import { bookings, holds, passengers, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { listings } from '#/db/schema/distribution.ts';
import type { DepartureRow, Except } from '../departures/capacity.ts';
import { conflict, daysUntil, found } from '../shared.ts';

const { orgId, ...channelColumns } = getTableColumns(channels);
const { orgId: _listingOrg, ...listingFields } = getTableColumns(listings);

export { channelColumns };

export const listingColumns = listingFields;

export const loadChannel = async (tx: Tx, id: string) =>
  found(
    (await tx.select(channelColumns).from(channels).where(eq(channels.id, id)))[0],
    'No such channel',
  );

type Target = Pick<DepartureRow, 'id' | 'tourId'>;

const listingFor = async (tx: Tx, channelId: string, departure: Target) => {
  const rows = await tx
    .select(listingColumns)
    .from(listings)
    .where(
      and(
        eq(listings.channelId, channelId),
        eq(listings.tourId, departure.tourId),
        or(isNull(listings.departureId), eq(listings.departureId, departure.id)),
      ),
    );

  return rows.find((row) => row.departureId !== null) ?? rows[0];
};

const channelSeats = async (
  tx: Tx,
  channelId: string,
  departureId: string,
  except: Except = {},
) => {
  const [confirmed] = await tx
    .select({ seats: count(passengers.id) })
    .from(passengers)
    .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
    .where(
      and(
        eq(bookings.departureId, departureId),
        eq(bookings.channelId, channelId),
        inArray(bookings.status, [...SEAT_TAKING]),
        except.bookingId ? ne(bookings.id, except.bookingId) : undefined,
      ),
    );

  const [held] = await tx
    .select({ seats: sum(holds.seats).mapWith(Number) })
    .from(holds)
    .where(
      and(
        eq(holds.departureId, departureId),
        eq(holds.channelId, channelId),
        eq(holds.status, 'active'),
        gt(holds.expiresAt, sql`now()`),
        except.holdId ? ne(holds.id, except.holdId) : undefined,
      ),
    );

  return (confirmed?.seats ?? 0) + (held?.seats ?? 0);
};

const allocationLeft = async (
  tx: Tx,
  channelId: string,
  departure: Target,
  except: Except = {},
) => {
  const listing = await listingFor(tx, channelId, departure);

  if (listing?.allocation === null || listing?.allocation === undefined) return null;

  return Math.max(
    listing.allocation - (await channelSeats(tx, channelId, departure.id, except)),
    0,
  );
};

export const assertAllocation = async (
  tx: Tx,
  channelId: string,
  departure: DepartureRow,
  seats: number,
  except: Except = {},
) => {
  const left = await allocationLeft(tx, channelId, departure, except);

  if (left !== null && seats > left) {
    throw conflict(
      left > 0
        ? `Only ${left} seats are left for this channel on ${departure.code}`
        : `This channel has no seats left on ${departure.code}`,
      { code: 'SOLD_OUT', available: left, requested: seats },
    );
  }
};

export const assertChannelSells = async (
  tx: Tx,
  channelId: string,
  departure: DepartureRow,
  seats: number,
  except: Except = {},
) => {
  const channel = await loadChannel(tx, channelId);

  if (!channel.active) {
    throw conflict(`${channel.name} is switched off`, { code: 'CHANNEL_INACTIVE' });
  }

  const listing = await listingFor(tx, channelId, departure);

  if (!listing?.published) {
    throw conflict(`${channel.name} doesn't sell departure ${departure.code}`, {
      code: 'NOT_LISTED',
    });
  }

  if (listing.cutoffDays !== null && daysUntil(departure.startDate) < listing.cutoffDays) {
    throw conflict(
      `${channel.name} stops selling ${listing.cutoffDays} days before a departure starts`,
      { code: 'CHANNEL_CUTOFF' },
    );
  }

  await assertAllocation(tx, channelId, departure, seats, except);

  return { channel, commissionPercent: listing.commissionPercent ?? channel.commissionPercent };
};
