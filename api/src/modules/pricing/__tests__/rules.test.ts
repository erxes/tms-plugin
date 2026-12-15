import { describe, expect, it } from 'vite-plus/test';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

describe('one price rule', () => {
  it('returns the row the list shows, with its departure', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client);

    const rule = await client.prices.create({
      tourId: tour.id,
      departureId: departure.id,
      passengerType: 'child',
      amount: 500_000,
      label: 'Early bird',
    });

    const listed = (await client.prices.list({ tourId: tour.id })).find(
      (row) => row.id === rule.id,
    );

    expect(await client.prices.get({ id: rule.id })).toEqual(listed);
    expect(listed).toMatchObject({
      departureCode: departure.code,
      departureStartDate: departure.startDate,
    });
  });

  it('is not found in another organisation and needs the view permission', async () => {
    const org = newOrg();
    const { tour } = await openDeparture(clientAs(org));

    const { id } = await clientAs(org).prices.create({
      tourId: tour.id,
      passengerType: 'infant',
      amount: 0,
    });

    await expect(clientAs(newOrg()).prices.get({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(clientAs(org, []).prices.get({ id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
