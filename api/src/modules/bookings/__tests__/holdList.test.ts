import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe("the organisation's seat holds", () => {
  it('lists the live holds newest first with what keeps them, by state or searched', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 10);

    const cart = await client.holds.create({ departureId: departure.id, seats: 2 });
    const making = await client.holds.create({ departureId: departure.id, seats: 1 });

    const booking = await client.bookings.create({
      departureId: departure.id,
      holdId: making.id,
      passengers: people(1),
    });

    const lapsed = await client.holds.create({ departureId: departure.id, seats: 1 });
    const freed = await client.holds.create({ departureId: departure.id, seats: 1 });

    await client.holds.release({ id: freed.id });
    await withOrg(org, (tx) =>
      tx
        .update(holds)
        .set({ expiresAt: sql`now() - interval '1 minute'` })
        .where(eq(holds.id, lapsed.id)),
    );

    const live = await client.holds.listAll({});

    expect(live.items.map((row) => [row.id, row.seats, row.live])).toEqual([
      [making.id, 1, true],
      [cart.id, 2, true],
    ]);
    expect(live.items[0]).toMatchObject({
      departureCode: departure.code,
      startDate: departure.startDate,
      bookingId: booking.id,
      bookingNumber: booking.number,
      waitlistId: null,
    });
    expect(live.items[1]).toMatchObject({ bookingId: null, channelName: null });

    expect((await client.holds.listAll({ state: 'lapsed' })).items).toEqual([
      expect.objectContaining({ id: lapsed.id, live: false }),
    ]);
    expect((await client.holds.listAll({ state: 'released' })).items).toEqual([
      expect.objectContaining({ id: freed.id, status: 'released' }),
    ]);
    expect((await client.holds.listAll({ search: booking.number })).items).toEqual([
      expect.objectContaining({ id: making.id }),
    ]);

    const first = await client.holds.listAll({ limit: 1 });
    const next = await client.holds.listAll({ limit: 1, cursor: first.nextCursor ?? '' });

    expect([...first.items, ...next.items].map((row) => row.id)).toEqual([making.id, cart.id]);
    expect(next.nextCursor).toBeNull();

    await expect(clientAs(newOrg()).holds.listAll({})).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(clientAs(org, [PERMISSIONS.view]).holds.listAll({})).rejects.toMatchObject({
      status: 403,
    });
  });
});
