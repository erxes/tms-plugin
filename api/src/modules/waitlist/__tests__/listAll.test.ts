import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, newOrg, openDeparture, people, where } from '#/test/helpers.ts';

serveApi();

describe("the organisation's waitlist", () => {
  it('lists the travellers in line on every departure newest first, by status or searched', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 2);

    await client.bookings.create({ departureId: departure.id, passengers: people(2) });

    const traveller = (firstName: string, phone: string) =>
      addCustomer(org, { firstName, lastName: 'Bold', primaryPhone: phone }).id;

    const saraa = await client.waitlist.add({
      departureId: departure.id,
      customerId: traveller('Saraa', '+97699001100'),
      seats: 2,
    });

    const tuul = await client.waitlist.add({
      departureId: departure.id,
      customerId: traveller('Tuul', '+97699001101'),
      seats: 1,
    });

    const nomin = await client.waitlist.add({
      departureId: departure.id,
      customerId: traveller('Nomin', '+97699001102'),
      seats: 1,
    });

    await client.waitlist.remove({ id: tuul.id });

    const inLine = await client.waitlist.listAll({
      filter: where('subject.status', 'removed', 'neq'),
    });

    expect(inLine.items.map((row) => [row.customerName, row.position, row.status])).toEqual([
      ['Nomin Bold', 2, 'waiting'],
      ['Saraa Bold', 1, 'waiting'],
    ]);
    expect(inLine.items[0]).toMatchObject({
      id: nomin.id,
      departureId: departure.id,
      departureCode: departure.code,
      startDate: departure.startDate,
      seats: 1,
    });

    await expect(client.waitlist.get({ id: nomin.id })).resolves.toEqual(inLine.items[0]);
    await expect(client.waitlist.get({ id: tuul.id })).resolves.toMatchObject({
      status: 'removed',
      position: null,
      customerName: 'Tuul Bold',
    });
    await expect(clientAs(newOrg()).waitlist.get({ id: nomin.id })).rejects.toMatchObject({
      status: 404,
    });

    expect(
      (await client.waitlist.listAll({ filter: where('subject.status', 'removed') })).items,
    ).toEqual([expect.objectContaining({ id: tuul.id, customerName: 'Tuul Bold' })]);
    expect((await client.waitlist.listAll({ search: 'sara' })).items).toEqual([
      expect.objectContaining({ id: saraa.id }),
    ]);
    expect((await client.waitlist.listAll({ search: departure.code })).items).toHaveLength(3);

    const filter = where('subject.status', 'removed', 'neq');
    const first = await client.waitlist.listAll({ limit: 1, filter });

    const next = await client.waitlist.listAll({
      limit: 1,
      filter,
      cursor: first.nextCursor ?? '',
    });

    expect([...first.items, ...next.items].map((row) => row.id)).toEqual([nomin.id, saraa.id]);
    expect(next.nextCursor).toBeNull();

    await expect(clientAs(newOrg()).waitlist.listAll({})).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(clientAs(org, [PERMISSIONS.view]).waitlist.listAll({})).rejects.toMatchObject({
      status: 403,
    });
  });
});
