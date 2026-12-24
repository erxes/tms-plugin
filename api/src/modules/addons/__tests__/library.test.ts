import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { auditOf, clientAs, newOrg, openDeparture, where } from '#/test/helpers.ts';

describe('add-on library', () => {
  it('keeps reusable add-ons newest first, finds them by name, changes and deletes them', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const horse = await client.addonLibrary.create({
      name: 'Horse riding',
      description: 'Two hours with a herder.',
      price: 80_000,
      currency: 'MNT',
    });

    const transfer = await client.addonLibrary.create({
      name: 'Airport transfer',
      unit: 'per_booking',
      price: 50_000,
      currency: 'MNT',
    });

    expect(horse).toMatchObject({ unit: 'per_passenger', active: true, createdBy: `user-${org}` });
    expect((await client.addonLibrary.list({})).items.map((item) => item.name)).toEqual([
      'Airport transfer',
      'Horse riding',
    ]);
    expect((await client.addonLibrary.list({ search: 'horse' })).items).toEqual([horse]);

    await client.addonLibrary.update({ id: transfer.id, active: false, price: 60_000 });

    expect(await client.addonLibrary.get({ id: transfer.id })).toMatchObject({
      active: false,
      price: 60_000,
    });
    expect(
      (await client.addonLibrary.list({ filter: where('subject.active', true) })).items,
    ).toEqual([horse]);
    expect(await client.addonLibrary.remove({ id: horse.id })).toEqual({ id: horse.id });
    await expect(client.addonLibrary.get({ id: horse.id })).rejects.toThrow(
      'No such library add-on',
    );
    expect((await auditOf(org)).map((entry) => entry.action)).toEqual([
      'tms.addon_library.created',
      'tms.addon_library.created',
      'tms.addon_library.updated',
      'tms.addon_library.deleted',
    ]);
  });

  it('shows another organisation nothing, and needs tour manage to change it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const item = await client.addonLibrary.create({ name: 'Map', price: 1, currency: 'MNT' });
    const stranger = clientAs(newOrg());

    expect((await stranger.addonLibrary.list({})).items).toEqual([]);
    await expect(stranger.addonLibrary.get({ id: item.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const viewer = clientAs(org, [PERMISSIONS.view]);

    expect((await viewer.addonLibrary.list({})).items).toHaveLength(1);
    await expect(
      viewer.addonLibrary.create({ name: 'Tent', price: 1, currency: 'MNT' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.addonLibrary.update({ id: item.id, price: 2 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.addonLibrary.remove({ id: item.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it("copies library items into a tour after its own add-ons, refusing another currency's", async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client);

    await client.addons.create({ tourId: tour.id, name: 'Camel ride', price: 80_000 });

    const horse = await client.addonLibrary.create({
      name: 'Horse riding',
      description: 'Two hours with a herder.',
      translations: { mn: { name: 'Морь унах' } },
      price: 90_000,
      currency: 'MNT',
      active: false,
    });

    const bag = await client.addonLibrary.create({
      name: 'Sleeping bag',
      unit: 'per_booking',
      price: 20_000,
      currency: 'MNT',
    });

    const dollars = await client.addonLibrary.create({
      name: 'Guide tip',
      price: 1_000,
      currency: 'USD',
    });

    const copied = await client.addons.addFromLibrary({
      tourId: tour.id,
      ids: [horse.id, bag.id, horse.id],
    });

    expect(copied).toMatchObject([
      {
        tourId: tour.id,
        name: 'Horse riding',
        description: 'Two hours with a herder.',
        translations: { mn: { name: 'Морь унах' } },
        unit: 'per_passenger',
        price: 90_000,
        active: true,
        position: 1,
      },
      { name: 'Sleeping bag', unit: 'per_booking', price: 20_000, position: 2 },
    ]);

    await client.addonLibrary.update({ id: bag.id, price: 25_000 });
    await client.addonLibrary.remove({ id: horse.id });

    expect(
      (await client.addons.list({ tourId: tour.id })).map((addon) => [addon.name, addon.price]),
    ).toEqual([
      ['Camel ride', 80_000],
      ['Horse riding', 90_000],
      ['Sleeping bag', 20_000],
    ]);
    await expect(
      client.addons.addFromLibrary({ tourId: tour.id, ids: [bag.id, dollars.id] }),
    ).rejects.toThrow('Guide tip is priced in USD, the tour in MNT');
    expect(await client.addons.list({ tourId: tour.id })).toHaveLength(3);
  });

  it("refuses another organisation's library item and a member without tour manage", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour } = await openDeparture(client);

    const theirs = await clientAs(newOrg()).addonLibrary.create({
      name: 'Kayak',
      price: 1,
      currency: 'MNT',
    });

    await expect(
      client.addons.addFromLibrary({ tourId: tour.id, ids: [theirs.id] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const mine = await client.addonLibrary.create({ name: 'Kayak', price: 1, currency: 'MNT' });

    await expect(
      clientAs(org, [PERMISSIONS.view]).addons.addFromLibrary({ tourId: tour.id, ids: [mine.id] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
