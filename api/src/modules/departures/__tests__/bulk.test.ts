import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('departures in bulk', () => {
  it('closes sales on every selected departure', async () => {
    const client = clientAs(newOrg());
    const first = (await openDeparture(client)).departure;
    const second = (await openDeparture(client)).departure;

    const closed = await client.departures.closeMany({ ids: [first.id, second.id] });

    expect(closed.map((departure) => departure.status)).toEqual(['closed', 'closed']);
    await expect(client.departures.closeMany({ ids: [first.id] })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('cancels every selected departure with its live bookings, or none', async () => {
    const client = clientAs(newOrg());
    const first = (await openDeparture(client)).departure;
    const second = (await openDeparture(client)).departure;

    const booking = await client.bookings.create({
      departureId: first.id,
      passengers: people(2),
    });

    await client.departures.cancel({ id: second.id, reason: 'Road closed' });
    await expect(
      client.departures.cancelMany({ ids: [first.id, second.id], reason: 'Storm' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'on_hold',
    });

    const third = (await openDeparture(client)).departure;

    const cancelled = await client.departures.cancelMany({
      ids: [first.id, third.id],
      reason: 'Storm',
    });

    expect(cancelled).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          status: 'cancelled',
          cancelledBookings: [booking.id],
        }),
        expect.objectContaining({ id: third.id, status: 'cancelled', cancelledBookings: [] }),
      ]),
    );
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'cancelled',
    });
  });

  it("refuses another organisation's departures and members without the permission", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    await expect(
      clientAs(newOrg()).departures.closeMany({ ids: [departure.id] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      clientAs(org, [PERMISSIONS.view, PERMISSIONS.departureManage]).departures.cancelMany({
        ids: [departure.id],
        reason: 'Storm',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      clientAs(org, [PERMISSIONS.view]).departures.closeMany({ ids: [departure.id] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
