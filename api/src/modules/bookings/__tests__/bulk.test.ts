import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { type Client, clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

const twoBookings = async (client: Client) => {
  const { departure } = await openDeparture(client, 10, 40);
  const book = () => client.bookings.create({ departureId: departure.id, passengers: people(2) });

  return { departure, first: await book(), second: await book() };
};

describe('cancelling bookings in bulk', () => {
  it('cancels every selected booking with one reason and its policy refund', async () => {
    const client = clientAs(newOrg());
    const { first, second } = await twoBookings(client);

    await client.bookings.confirm({ id: first.id });

    const cancelled = await client.bookings.cancelMany({
      ids: [second.id, first.id, first.id],
      reason: 'Group withdrew',
    });

    expect(cancelled).toHaveLength(2);
    expect(cancelled).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, status: 'cancelled', refundDue: 0 }),
        expect.objectContaining({ id: second.id, status: 'cancelled' }),
      ]),
    );
    await expect(client.bookings.get({ id: first.id })).resolves.toMatchObject({
      status: 'cancelled',
      cancelReason: 'Group withdrew',
    });
  });

  it('cancels none when one of them cannot be cancelled', async () => {
    const client = clientAs(newOrg());
    const { first, second } = await twoBookings(client);

    await client.bookings.cancel({ id: first.id, reason: 'Sick' });

    await expect(
      client.bookings.cancelMany({ ids: [first.id, second.id], reason: 'Group withdrew' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(client.bookings.get({ id: second.id })).resolves.toMatchObject({
      status: 'on_hold',
    });
  });

  it("refuses another organisation's bookings and members without the permission", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { first } = await twoBookings(client);

    await expect(
      clientAs(newOrg()).bookings.cancelMany({ ids: [first.id], reason: 'Nope' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      clientAs(org, [PERMISSIONS.view, PERMISSIONS.bookingView]).bookings.cancelMany({
        ids: [first.id],
        reason: 'Nope',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(client.bookings.get({ id: first.id })).resolves.toMatchObject({
      status: 'on_hold',
    });
  });
});
