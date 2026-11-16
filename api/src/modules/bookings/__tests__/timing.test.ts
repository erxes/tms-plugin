import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { clientAs, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('refund days and lapsed holds', () => {
  it('counts refund days in the organisation time zone, a calendar day off UTC', async () => {
    const client = clientAs(newOrg());
    const ahead = new Date().getUTCHours() >= 10;
    const { departure } = await openDeparture(client, 5, ahead ? 7 : 6);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await client.settings.update({ timezone: ahead ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago' });

    await expect(client.bookings.cancel({ id: booking.id, reason: 'Ill' })).resolves.toMatchObject({
      refundPercent: ahead ? 0 : 50,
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
