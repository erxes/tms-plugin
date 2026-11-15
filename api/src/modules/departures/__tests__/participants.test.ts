import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, newOrg, openDeparture } from '#/test/helpers.ts';

describe('departure participants', () => {
  it('never needs more participants than it has seats', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 6);

    await expect(
      client.departures.create({
        tourId: tour.id,
        startDate: daysFromNow(60),
        capacity: 4,
        minParticipants: 5,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      client.departures.update({ id: departure.id, minParticipants: 7 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    await client.departures.update({ id: departure.id, minParticipants: 4 });

    await expect(
      client.departures.setCapacity({ id: departure.id, capacity: 3 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      capacity: 6,
      minParticipants: 4,
    });
    await expect(
      client.departures.setCapacity({ id: departure.id, capacity: 4 }),
    ).resolves.toMatchObject({ capacity: 4, minParticipants: 4 });
  });
});
