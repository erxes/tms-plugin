import { and, eq, getTableColumns, isNull, or } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { channels } from '#/db/schema/catalog.ts';
import { listings } from '#/db/schema/distribution.ts';
import { type DepartureRow, type Except, seatCounts } from '../departures/capacity.ts';
import { dayIn, daysBetween } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found } from '../shared.ts';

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

export const allocationOf = (
  listing: { allocation: number | null } | undefined,
  taken: { confirmed: number; held: number },
) =>
  listing?.allocation === null || listing?.allocation === undefined
    ? null
    : Math.max(listing.allocation - taken.confirmed - taken.held, 0);

export const allocationLeft = async (
  tx: Tx,
  channelId: string,
  departure: Target,
  except: Except = {},
) => {
  const listing = await listingFor(tx, channelId, departure);

  if (listing?.allocation === null || listing?.allocation === undefined) return null;

  return allocationOf(
    listing,
    (await seatCounts(tx, [departure.id], except, channelId)).get(departure.id) ?? {
      confirmed: 0,
      held: 0,
    },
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
        ? `Only ${left === 1 ? '1 seat is' : `${left} seats are`} left for this channel on ${departure.code}`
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

  if (
    listing.cutoffDays !== null &&
    daysBetween(dayIn(await timezoneOf(tx)), departure.startDate) <= listing.cutoffDays
  ) {
    throw conflict(
      `${channel.name} stops selling ${listing.cutoffDays === 1 ? '1 day' : `${listing.cutoffDays} days`} before a departure starts`,
      { code: 'CHANNEL_CUTOFF' },
    );
  }

  await assertAllocation(tx, channelId, departure, seats, except);

  return { channel, commissionPercent: listing.commissionPercent ?? channel.commissionPercent };
};
