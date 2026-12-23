import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

describe('channel settings', () => {
  it('shares a catalogue record until assigned and never accepts a foreign channel', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const other = clientAs(newOrg());
    const a = await client.channels.create({ name: 'Web', kind: 'website' });
    const b = await client.channels.create({ name: 'Partner', kind: 'agent' });
    const web = { channelId: a.id };
    const partner = { channelId: b.id };
    const item = { name: 'Ski', price: 100, currency: 'MNT' };
    const shared = await client.addonLibrary.create(item);
    const own = await client.addonLibrary.create({ ...item, name: 'Tent', ...web });

    await expect(client.addonLibrary.list(web)).resolves.toMatchObject({
      items: [{ id: own.id }, { id: shared.id }],
    });
    await expect(client.addonLibrary.list(partner)).resolves.toMatchObject({
      items: [{ id: shared.id }],
    });
    await client.addonLibrary.update({ id: own.id, ...partner });
    await expect(client.addonLibrary.list(web)).resolves.toMatchObject({
      items: [{ id: shared.id }],
    });
    expect((await client.addonLibrary.list({})).items).toHaveLength(2);
    await expect(other.addonLibrary.create({ ...item, ...partner })).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      clientAs(org, [PERMISSIONS.view]).addonLibrary.update({ id: own.id, ...web }),
    ).rejects.toMatchObject({ status: 403 });

    for (const places of [client.destinations, client.tourCategories]) {
      const place = await places.create({ name: 'Valley', ...partner });

      await expect(places.list(web)).resolves.toMatchObject({ items: [] });
      await expect(places.list(partner)).resolves.toMatchObject({ items: [{ id: place.id }] });
      await places.update({ id: place.id, channelId: null });
      await expect(places.list(web)).resolves.toMatchObject({ items: [{ id: place.id }] });
    }
  });

  it('checks the code against the booking channel on creation and on a later price change', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client);
    const web = await client.channels.create({ name: 'Web', kind: 'website' });
    const partner = await client.channels.create({ name: 'Partner', kind: 'agent' });

    for (const channel of [web, partner])
      await client.listings.save({ channelId: channel.id, tourId: tour.id });

    const code = await client.promotions.create({
      code: 'WEB10',
      kind: 'percent',
      percent: 10,
      channelId: web.id,
    });

    const shared = await client.promotions.create({ code: 'ALL5', kind: 'percent', percent: 5 });

    await expect(client.promotions.list({ channelId: partner.id })).resolves.toMatchObject({
      items: [{ id: shared.id }],
    });
    const input = { departureId: departure.id, passengers: people(1), promoCode: code.code };

    await expect(client.bookings.create(input)).rejects.toMatchObject({ status: 409 });
    await expect(client.bookings.create({ ...input, channelId: partner.id })).rejects.toMatchObject(
      { status: 409 },
    );
    await expect(client.bookings.create({ ...input, channelId: web.id })).resolves.toMatchObject({
      price: { promotion: { code: code.code } },
    });

    const sale = await client.bookings.create({
      ...input,
      channelId: partner.id,
      promoCode: shared.code,
    });

    await expect(
      client.bookings.update({ id: sale.id, promoCode: code.code }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(client.promotions.get({ id: code.id })).resolves.toMatchObject({ uses: 1 });
  });
});
