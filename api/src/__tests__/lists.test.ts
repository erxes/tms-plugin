import { describe, expect, it } from 'vite-plus/test';
import { addCompany, addCustomer } from '#/test/fake-core.ts';
import { ALL, clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

type Rule = { path: string; op: string; value?: unknown } | Group;

type Group = { match: 'all' | 'any'; rules: Rule[] };

const all = (...rules: Rule[]): Group => ({ match: 'all', rules });
const any = (...rules: Rule[]): Group => ({ match: 'any', rules });
const filter = (group: Group) => JSON.stringify(group);
const idsOf = (page: { items: { id: string }[] }) => page.items.map((item) => item.id).toSorted();
const sorted = (...ids: string[]) => ids.toSorted();

const refused = { code: 'INVALID_FILTER', status: 400 };

describe('list filters', () => {
  it('narrows bookings by status, text, member and a nested group, and refuses an unknown path', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const other = clientAs(org, ALL, 'user-other');
    const { departure } = await openDeparture(client, 20);

    const first = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const second = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    const third = await other.bookings.create({ departureId: departure.id, passengers: people(1) });

    await client.bookings.confirm({ id: second.id });

    const list = (group: Group) => client.bookings.list({ filter: filter(group) });

    expect(
      idsOf(await list(all({ path: 'subject.status', op: 'in', value: ['confirmed'] }))),
    ).toEqual([second.id]);
    expect(
      idsOf(await list(all({ path: 'subject.number', op: 'contains', value: first.number }))),
    ).toEqual([first.id]);
    expect(idsOf(await list(all({ path: 'subject.createdBy', op: 'eq', value: 'me' })))).toEqual(
      sorted(first.id, second.id),
    );
    expect(
      idsOf(
        await list(
          all(
            { path: 'subject.status', op: 'neq', value: 'confirmed' },
            any(
              { path: 'subject.number', op: 'eq', value: first.number },
              { path: 'subject.number', op: 'eq', value: third.number },
            ),
          ),
        ),
      ),
    ).toEqual(sorted(first.id, third.id));
    await expect(
      list(all({ path: 'subject.typedPhone', op: 'contains', value: '9' })),
    ).rejects.toMatchObject(refused);
    await expect(list(all({ path: 'subject.number', op: 'gt', value: 3 }))).rejects.toMatchObject(
      refused,
    );
    await expect(client.bookings.list({ filter: '{"match":' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('narrows departures and tours, upcoming departures first', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10, 30);

    const soon = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(3),
      capacity: 4,
    });

    const past = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(-20),
      capacity: 4,
    });

    const other = await client.tours.create({
      code: 'STEPPE',
      name: 'Steppe ride',
      durationDays: 2,
      currency: 'MNT',
    });

    expect((await client.departures.list({})).items.map((row) => row.id)).toEqual([
      soon.id,
      departure.id,
      past.id,
    ]);

    const departures = (group: Group) => client.departures.list({ filter: filter(group) });

    expect(
      idsOf(await departures(all({ path: 'subject.status', op: 'in', value: ['open'] }))),
    ).toEqual([departure.id]);
    expect(
      idsOf(
        await departures(
          all(
            { path: 'subject.tourName', op: 'contains', value: 'gobi' },
            any(
              { path: 'subject.startDate', op: 'within_next', value: { amount: 7, unit: 'days' } },
              {
                path: 'subject.startDate',
                op: 'more_than_ago',
                value: { amount: 7, unit: 'days' },
              },
            ),
          ),
        ),
      ),
    ).toEqual(sorted(soon.id, past.id));
    await expect(
      departures(all({ path: 'subject.orgId', op: 'eq', value: 'x' })),
    ).rejects.toMatchObject(refused);

    const tours = (group: Group) => client.tours.list({ filter: filter(group) });

    expect(idsOf(await tours(all({ path: 'subject.status', op: 'eq', value: 'draft' })))).toEqual([
      other.id,
    ]);
    expect(
      idsOf(await tours(all({ path: 'subject.name', op: 'contains', value: 'gobi' }))),
    ).toEqual([tour.id]);
    expect(
      idsOf(
        await tours(
          any(
            all({ path: 'subject.durationDays', op: 'gte', value: 3 }),
            all({ path: 'subject.code', op: 'eq', value: 'steppe' }),
          ),
        ),
      ),
    ).toEqual(sorted(tour.id, other.id));
    expect(idsOf(await tours(all({ path: 'subject.durationDays', op: 'lt', value: 3 })))).toEqual([
      other.id,
    ]);
    await expect(
      tours(all({ path: 'subject.description', op: 'contains', value: 'x' })),
    ).rejects.toMatchObject(refused);
  });

  it('narrows suppliers, resources and channels, and pages them by name', async () => {
    const client = clientAs(newOrg());
    const camp = await client.suppliers.create({ name: 'Gobi Camp', type: 'hotel' });
    const bus = await client.suppliers.create({ name: 'Blue Bus', type: 'transport' });
    const cafe = await client.suppliers.create({ name: 'Cafe Nomad', type: 'meals' });

    await client.suppliers.setStatus({ id: camp.id, status: 'approved' });

    const suppliers = (group: Group) => client.suppliers.list({ filter: filter(group) });

    expect(
      idsOf(await suppliers(all({ path: 'subject.status', op: 'in', value: ['approved'] }))),
    ).toEqual([camp.id]);
    expect(
      idsOf(await suppliers(all({ path: 'subject.type', op: 'contains', value: 'trans' }))),
    ).toEqual([bus.id]);
    expect(
      idsOf(
        await suppliers(
          any(
            { path: 'subject.name', op: 'starts_with', value: 'cafe' },
            all({ path: 'subject.status', op: 'eq', value: 'approved' }),
          ),
        ),
      ),
    ).toEqual(sorted(camp.id, cafe.id));
    expect(
      idsOf(await suppliers(all({ path: 'subject.name', op: 'starts_with', value: 'nomad' }))),
    ).toEqual([]);
    await expect(
      suppliers(all({ path: 'subject.paymentTerms', op: 'contains', value: 'x' })),
    ).rejects.toMatchObject(refused);

    const firstPage = await client.suppliers.list({ limit: 2 });
    const nextPage = await client.suppliers.list({ limit: 2, cursor: firstPage.nextCursor ?? '' });

    expect([...firstPage.items, ...nextPage.items].map((row) => row.name)).toEqual([
      'Blue Bus',
      'Cafe Nomad',
      'Gobi Camp',
    ]);
    expect(nextPage.nextCursor).toBeNull();

    const guide = await client.resources.create({
      type: 'guide',
      name: 'Bold',
      languages: ['en', 'mn'],
    });

    const van = await client.resources.create({ type: 'vehicle', name: 'Van 12', capacity: 12 });

    await client.resources.update({ id: van.id, status: 'blocked' });

    const resources = (group: Group) => client.resources.list({ filter: filter(group) });

    expect(
      idsOf(await resources(all({ path: 'subject.status', op: 'eq', value: 'blocked' }))),
    ).toEqual([van.id]);
    expect(
      idsOf(await resources(all({ path: 'subject.languages', op: 'contains', value: 'mn' }))),
    ).toEqual([guide.id]);
    expect(
      idsOf(
        await resources(
          any(
            all({ path: 'subject.capacity', op: 'gt', value: 10 }),
            all({ path: 'subject.type', op: 'in', value: ['guide'] }),
          ),
        ),
      ),
    ).toEqual(sorted(guide.id, van.id));
    await expect(
      resources(all({ path: 'subject.license', op: 'contains', value: 'x' })),
    ).rejects.toMatchObject(refused);

    const web = await client.channels.create({ name: 'Website', kind: 'website' });
    const agent = await client.channels.create({ name: 'Nomad Agency', kind: 'agent' });

    await client.channels.update({ id: web.id, active: false });

    const channels = (group: Group) => client.channels.list({ filter: filter(group) });

    expect(idsOf(await channels(all({ path: 'subject.active', op: 'eq', value: false })))).toEqual([
      web.id,
    ]);
    expect(
      idsOf(await channels(all({ path: 'subject.name', op: 'contains', value: 'nomad' }))),
    ).toEqual([agent.id]);
    expect(
      idsOf(
        await channels(
          any(
            { path: 'subject.kind', op: 'eq', value: 'agent' },
            all({ path: 'subject.active', op: 'eq', value: false }),
          ),
        ),
      ),
    ).toEqual(sorted(web.id, agent.id));
    await expect(
      channels(all({ path: 'subject.notes', op: 'contains', value: 'x' })),
    ).rejects.toMatchObject(refused);
  });

  it('narrows bookings by their core customer and suppliers by their core company', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 20);
    const bat = addCustomer(org, { firstName: 'Bat' });
    const saraa = addCustomer(org, { firstName: 'Saraa' });

    const book = (customerId: string) =>
      client.bookings.create({ departureId: departure.id, customerId, passengers: people(1) });

    const first = await book(bat.id);
    const second = await book(saraa.id);
    const third = await book(bat.id);

    const bookings = (group: Group) => client.bookings.list({ filter: filter(group) });

    expect(
      idsOf(await bookings(all({ path: 'subject.customerId', op: 'eq', value: bat.id }))),
    ).toEqual(sorted(first.id, third.id));
    expect(
      idsOf(await bookings(all({ path: 'subject.customerId', op: 'not_in', value: [bat.id] }))),
    ).toEqual([second.id]);
    await expect(
      bookings(all({ path: 'subject.customerId', op: 'contains', value: 'Bat' })),
    ).rejects.toMatchObject(refused);

    const camp = addCompany(org, { primaryName: 'Gobi Camp' });
    const linked = await client.suppliers.create({ companyId: camp.id });

    await client.suppliers.create({ name: 'Blue Bus' });

    const suppliers = (group: Group) => client.suppliers.list({ filter: filter(group) });

    expect(
      idsOf(await suppliers(all({ path: 'subject.companyId', op: 'in', value: [camp.id] }))),
    ).toEqual([linked.id]);
  });

  it('sorts a list by the column its header picks, in pages', async () => {
    const client = clientAs(newOrg());

    for (const [code, name, durationDays] of [
      ['B', 'Altai', 5],
      ['C', 'Gobi', 2],
      ['A', 'Khuvsgul', 9],
    ] as const) {
      await client.tours.create({ code, name, durationDays, currency: 'MNT' });
    }

    const codes = async (sort: { by: 'code' | 'days'; direction: 'asc' | 'desc' }) => {
      const first = await client.tours.list({ sort, limit: 2 });
      const next = await client.tours.list({ sort, limit: 2, cursor: first.nextCursor ?? '' });

      return [...first.items, ...next.items].map((tour) => tour.code);
    };

    expect(await codes({ by: 'code', direction: 'asc' })).toEqual(['A', 'B', 'C']);
    expect(await codes({ by: 'days', direction: 'desc' })).toEqual(['A', 'B', 'C']);
    expect(await codes({ by: 'days', direction: 'asc' })).toEqual(['C', 'B', 'A']);
  });
});
