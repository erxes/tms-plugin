import { and, eq, exists, getTableColumns, isNull, or } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { channels, tours } from '#/db/schema/catalog.ts';
import { listings } from '#/db/schema/distribution.ts';
import { type DepartureRow, type Except, seatCounts } from '../departures/capacity.ts';
import { dayIn, daysBetween } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found } from '../shared.ts';

// `origins` and `portal_shared` are retired columns.
const { orgId, origins, portalShared, ...channelColumns } = getTableColumns(channels);
const { orgId: _listingOrg, ...listingFields } = getTableColumns(listings);

export { channelColumns };

/** The tour is on sale through the channel: it, or one of its departures, has a published listing. */
export const listedOn = (tx: Tx, channelId: string) =>
  exists(
    tx
      .select({ id: listings.id })
      .from(listings)
      .where(
        and(
          eq(listings.tourId, tours.id),
          eq(listings.channelId, channelId),
          eq(listings.published, true),
        ),
      ),
  );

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

const allocationLeft = async (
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
      left === 1
        ? 'Only 1 seat is left for this channel on {{code}}'
        : left > 0
          ? 'Only {{available}} seats are left for this channel on {{code}}'
          : 'This channel has no seats left on {{code}}',
      { code: departure.code, available: left },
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
    throw conflict(
      '{{channel}} is switched off',
      { channel: channel.name },
      { code: 'CHANNEL_INACTIVE' },
    );
  }

  const listing = await listingFor(tx, channelId, departure);

  if (!listing?.published) {
    throw conflict(
      "{{channel}} doesn't sell departure {{code}}",
      { channel: channel.name, code: departure.code },
      { code: 'NOT_LISTED' },
    );
  }

  if (
    listing.cutoffDays !== null &&
    daysBetween(dayIn(await timezoneOf(tx)), departure.startDate) <= listing.cutoffDays
  ) {
    throw conflict(
      listing.cutoffDays === 1
        ? '{{channel}} stops selling 1 day before a departure starts'
        : '{{channel}} stops selling {{days}} days before a departure starts',
      { channel: channel.name, days: listing.cutoffDays },
      { code: 'CHANNEL_CUTOFF' },
    );
  }

  await assertAllocation(tx, channelId, departure, seats, except);

  return { channel, commissionPercent: listing.commissionPercent ?? channel.commissionPercent };
};
