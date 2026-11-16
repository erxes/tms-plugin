import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { clientAs, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('refund days and lapsed holds', () => {
  it('counts refund days in the organisation time zone', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5, 7);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await client.settings.update({ timezone: 'Pacific/Kiritimati' });

    const local = new Date().getUTCHours() + 14 >= 24;

    await expect(client.bookings.cancel({ id: booking.id, reason: 'Ill' })).resolves.toMatchObject({
      refundPercent: local ? 0 : 50,
    });
  });

  it('tells listeners when a hold lapses and puts its booking back to pending', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 4);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await withOrg(org, (tx) =>
      tx.update(holds).set({ expiresAt: sql`now() - interval '1 minute'` }),
    );
    await client.holds.create({ departureId: departure.id, seats: 1 });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'pending',
      holdExpiresAt: null,
    });
    expect(
      (await eventsOf(org)).filter(
        (event) => event.type === 'tms.hold.released' && event.payload.lapsed === true,
      ),
    ).toMatchObject([{ payload: { holdId: booking.holdId, seats: 2 } }]);
  });
});
