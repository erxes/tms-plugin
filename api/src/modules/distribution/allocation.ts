import {
  type AnyColumn,
  and,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { listings } from '#/db/schema/distribution.ts';
import { type DepartureRow, type Except, seatCounts, type Seats } from '../departures/capacity.ts';
import { dayIn, daysBetween } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found } from '../shared.ts';

// `origins` and `portal_shared` are retired columns.
const { orgId, origins, portalShared, ...channelColumns } = getTableColumns(channels);
const { orgId: _listingOrg, ...listingFields } = getTableColumns(listings);

export { channelColumns };

/** The tour is on sale through the channel: it, or one of its departures, has a published listing. */
export const listedOn = (tx: Tx, channelId: string) =>
  inArray(
    tours.id,
    tx
      .select({ id: listings.tourId })
      .from(listings)
      .where(and(eq(listings.channelId, channelId), eq(listings.published, true))),
  );

export const listingColumns = listingFields;

export const loadChannel = async (tx: Tx, id: string) =>
  found(
    (await tx.select(channelColumns).from(channels).where(eq(channels.id, id)))[0],
    'No such channel',
  );

/** Shared records apply everywhere. Without a filter the member sees the entire catalogue. */
export const availableOn = (column: AnyColumn, channelId?: string) =>
  channelId ? or(isNull(column), eq(column, channelId)) : undefined;

export const checkChannel = async (tx: Tx, channelId?: string | null) => {
  if (channelId) await loadChannel(tx, channelId);
};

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

/** A departure override replaces the entire tour offer, including nullable limits. */
export const channelOffers = (tx: Tx, channelId: string) => {
  const fields = {
    tourId: listings.tourId,
    departureId: listings.departureId,
    published: listings.published,
    allocation: listings.allocation,
    cutoffDays: listings.cutoffDays,
  };

  const channel = eq(listings.channelId, channelId);

  const specific = tx
    .select(fields)
    .from(listings)
    .where(and(channel, isNotNull(listings.departureId)))
    .as('specific');

  const fallback = tx
    .select(fields)
    .from(listings)
    .where(and(channel, isNull(listings.departureId)))
    .as('fallback');

  return {
    specific,
    fallback,
    match: and(eq(specific.departureId, departures.id), eq(specific.tourId, departures.tourId)),
    inherit: and(isNull(specific.departureId), eq(fallback.tourId, departures.tourId)),
    published: or(eq(specific.published, true), eq(fallback.published, true)),
    allocation: sql<number | null>`coalesce(${specific.allocation}, ${fallback.allocation})`,
    cutoffDays: sql<number | null>`coalesce(${specific.cutoffDays}, ${fallback.cutoffDays})`,
  };
};

/** Keep the sets independent of the outer row so Postgres can hash them once per query.
 * Existing sales and live holds stay visible even after a listing is taken down. */
export const departureInChannel = (tx: Tx, channelId?: string) => {
  if (!channelId) return undefined;

  const channel = eq(listings.channelId, channelId);

  const overrides = (published: boolean) =>
    tx
      .select({ id: listings.departureId })
      .from(listings)
      .where(and(channel, isNotNull(listings.departureId), eq(listings.published, published)));

  const defaults = tx
    .select({ id: listings.tourId })
    .from(listings)
    .where(and(channel, isNull(listings.departureId), eq(listings.published, true)));

  return or(
    inArray(departures.id, overrides(true)),
    and(inArray(departures.tourId, defaults), notInArray(departures.id, overrides(false))),
    inArray(
      departures.id,
      tx
        .select({ id: bookings.departureId })
        .from(bookings)
        .where(eq(bookings.channelId, channelId)),
    ),
    inArray(
      departures.id,
      tx
        .select({ id: holds.departureId })
        .from(holds)
        .where(
          and(
            eq(holds.channelId, channelId),
            eq(holds.status, 'active'),
            gt(holds.expiresAt, sql`now()`),
          ),
        ),
    ),
  );
};

export const freeForChannel = (
  capacity: number,
  allocation: number | null,
  all: Seats,
  own: Seats,
) => {
  const free = Math.max(capacity - all.confirmed - all.held, 0);
  const left = allocationOf({ allocation }, own);

  return left === null ? free : Math.min(free, left);
};

/** A channel sees its own seats and the remaining shared inventory, capped by its allocation. */
export const seatsForView = async <T extends { id: string; capacity: number }>(
  tx: Tx,
  rows: T[],
  channelId?: string,
) => {
  const ids = rows.map((row) => row.id);
  const all = await seatCounts(tx, ids);
  const own = channelId ? await seatCounts(tx, ids, {}, channelId) : all;
  const limits = new Map<string, number | null>();

  if (channelId && ids.length) {
    const listing = channelOffers(tx, channelId);

    const offers = await tx
      .select({ id: departures.id, allocation: listing.allocation })
      .from(departures)
      .leftJoin(listing.specific, listing.match)
      .leftJoin(listing.fallback, listing.inherit)
      .where(and(inArray(departures.id, ids), listing.published));

    for (const offer of offers) limits.set(offer.id, offer.allocation);
  }

  return rows.map((row) => {
    const seats = own.get(row.id) ?? { confirmed: 0, held: 0 };

    const free =
      channelId && !limits.has(row.id)
        ? 0
        : freeForChannel(row.capacity, limits.get(row.id) ?? null, all.get(row.id) ?? seats, seats);

    return {
      ...row,
      capacity: channelId ? seats.confirmed + seats.held + free : row.capacity,
      confirmedSeats: seats.confirmed,
      heldSeats: seats.held,
      availableSeats: free,
      soldOut: free === 0,
    };
  });
};
