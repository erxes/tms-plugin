import { describe, expect, it } from 'vite-plus/test';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

describe('a tour’s currency', () => {
  it('changes a tour’s currency only before it has prices or departures', async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client, 10);

    await expect(client.tours.update({ id: tour.id, currency: 'USD' })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'The currency changes only before the tour has prices or departures',
    });
    expect((await client.tours.get({ id: tour.id })).currency).toBe('MNT');

    const fresh = await client.tours.create({ name: 'Khuvsgul', durationDays: 4, currency: 'MNT' });

    expect(await client.tours.update({ id: fresh.id, currency: 'USD' })).toMatchObject({
      currency: 'USD',
    });
    // The same currency again is no change.
    expect(await client.tours.update({ id: tour.id, currency: 'MNT', name: 'Gobi' })).toMatchObject(
      {
        name: 'Gobi',
      },
    );
  });
});
