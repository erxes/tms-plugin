import { and, asc, eq, gt, gte, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { listings } from '#/db/schema/distribution.ts';
import { dayIn } from '#/lib/days.ts';
import { seatCounts } from '#/modules/departures/capacity.ts';
import { allocationOf, loadChannel } from '#/modules/distribution/allocation.ts';
import { canBookOnline } from '#/modules/distribution/portals.ts';
import { timezoneOf } from '#/modules/settings/settings.ts';

/** Whether a departure sells: `available`, `full`, or `closed` (its sales ended). */
export const DEPARTURE_STATES = ['available', 'full', 'closed'] as const;

const none = { confirmed: 0, held: 0 };

/** The channel's listing that applies to a departure: its own, else its tour's. */
const listingOf = (tx: Tx, channelId: string) =>
  tx
    .select({
      published: listings.published,
      allocation: listings.allocation,
      cutoffDays: listings.cutoffDays,
    })
    .from(listings)
    .where(
      and(
        eq(listings.channelId, channelId),
        eq(listings.tourId, departures.tourId),
        or(isNull(listings.departureId), eq(listings.departureId, departures.id)),
      ),
    )
    .orderBy(sql`${listings.departureId} is null`)
    .limit(1)
    .as('listing');

type Counts = Awaited<ReturnType<typeof seatCounts>>;

/** A departure row with the seats the channel can still sell, and whether it sells. */
const sellable =
  (all: Counts, own: Counts) =>
  <T extends { id: string; capacity: number; allocation: number | null; selling: boolean }>({
    capacity,
    allocation,
    selling,
    ...row
  }: T) => {
    const taken = all.get(row.id) ?? none;
    const free = Math.max(capacity - taken.confirmed - taken.held, 0);
    const left = allocationOf({ allocation }, own.get(row.id) ?? none);
    const availableSeats = selling ? (left === null ? free : Math.min(free, left)) : 0;

    const state: (typeof DEPARTURE_STATES)[number] = !selling
      ? 'closed'
      : availableSeats === 0
        ? 'full'
        : 'available';

    // Full, with sales still open: a signed-in traveller can wait for freed seats.
    return {
      ...row,
      availableSeats,
      soldOut: availableSeats === 0,
      waitlistOpen: state === 'full',
      state,
    };
  };

/**
 * The channel's departures, soonest first, with the seats it can still sell. Only those on sale,
 * unless `closed`: then also the future ones whose sales closed, marked `closed`, never bookable.
 */
export const offered = async (
  tx: Tx,
  channelId: string,
  filter: SQL | undefined,
  limit: number,
  { closed = false }: { closed?: boolean } = {},
) => {
  const today = dayIn(await timezoneOf(tx));

  const listing = listingOf(tx, channelId);

  const onSale = and(
    eq(departures.status, 'open'),
    or(isNull(departures.bookingCutoff), gt(departures.bookingCutoff, sql`now()`)),
    or(
      isNull(listing.cutoffDays),
      sql`${departures.startDate} - ${today}::date - 1 >= ${listing.cutoffDays}`,
    ),
  );

  const rows = await tx
    .select({
      id: departures.id,
      tourId: departures.tourId,
      code: departures.code,
      startDate: departures.startDate,
      endDate: departures.endDate,
      departureTime: departures.departureTime,
      returnTime: departures.returnTime,
      bookingCutoff: departures.bookingCutoff,
      capacity: departures.capacity,
      currency: tours.currency,
      pricingMode: tours.pricingMode,
      minGroupSize: tours.minGroupSize,
      allocation: listing.allocation,
      selling: sql<boolean>`coalesce(${onSale}, false)`,
    })
    .from(departures)
    .innerJoin(tours, eq(tours.id, departures.tourId))
    .innerJoinLateral(listing, sql`true`)
    .where(
      and(
        eq(tours.status, 'published'),
        eq(tours.kind, 'product'),
        eq(listing.published, true),
        closed
          ? and(inArray(departures.status, ['open', 'closed']), gte(departures.startDate, today))
          : onSale,
        filter,
      ),
    )
    .orderBy(asc(departures.startDate), asc(departures.id))
    .limit(limit);

  const ids = rows.map((row) => row.id);
  const all = await seatCounts(tx, ids);
  const own = await seatCounts(tx, ids, {}, channelId);

  return rows.map(sellable(all, own));
};

/** The seats the website offers for the staff list's page of departures. */
export const websiteSeatsOf = async (tx: Tx, channelId: string, ids: string[]) => {
  const channel = await loadChannel(tx, channelId);

  const enabled =
    channel.active &&
    Boolean(channel.portalId) &&
    channel.portalScopes.includes('catalog:read') &&
    canBookOnline(channel.portalScopes);

  const rows =
    enabled && ids.length
      ? await offered(tx, channelId, inArray(departures.id, ids), ids.length, { closed: true })
      : [];

  return { enabled, seats: new Map(rows.map((row) => [row.id, row.availableSeats])) };
};
