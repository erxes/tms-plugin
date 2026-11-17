import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, newOrg, openDeparture } from '#/test/helpers.ts';

describe('readiness and resource windows', () => {
  it('stops a departure that was signed off when a required task is added since', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    await client.operations.markReady({ id: departure.id });

    const permits = await client.tasks.create({
      departureId: departure.id,
      title: 'Park permits',
      required: true,
    });

    await expect(client.departures.start({ id: departure.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { blocking: ['1 of 1 checklist tasks is open'] },
    });

    await client.tasks.update({ id: permits.id, status: 'completed' });
    await client.operations.markReady({ id: departure.id });

    expect(await client.departures.start({ id: departure.id })).toMatchObject({
      status: 'in_progress',
    });
  });

  it('keeps a guide on a departure that gets longer, so nobody else can book them then', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);
    const guide = await client.resources.create({ type: 'guide', name: 'Saraa' });

    await client.settings.update({ timezone: 'Asia/Ulaanbaatar' });
    await client.assignments.assign({ departureId: departure.id, resourceId: guide.id });
    // The tour runs three days from day 30; two more days end it on day 34.
    await client.departures.update({ id: departure.id, endDate: daysFromNow(34) });

    const [kept] = await client.assignments.list({ departureId: departure.id });

    expect(kept?.endsAt.toISOString()).toBe(`${daysFromNow(34)}T15:59:59.000Z`);

    const next = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(33),
      capacity: 10,
    });

    await expect(
      client.assignments.assign({ departureId: next.id, resourceId: guide.id }),
    ).rejects.toMatchObject({ data: { code: 'RESOURCE_CONFLICT' } });
  });

  it('frees the people and vehicles of a cancelled departure', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);
    const van = await client.resources.create({ type: 'vehicle', name: 'Van', capacity: 12 });

    await client.assignments.assign({ departureId: departure.id, resourceId: van.id });
    await client.departures.cancel({ id: departure.id, reason: 'Road closed' });

    const replacement = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(30),
      capacity: 10,
    });

    await expect(
      client.assignments.assign({ departureId: replacement.id, resourceId: van.id }),
    ).resolves.toMatchObject({ resourceId: van.id });
    // The cancelled departure keeps its assignment as history.
    expect(await client.assignments.list({ departureId: departure.id })).toHaveLength(1);
  });

  it('refuses a window that starts after the departure’s last day, with no end given', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);
    const guide = await client.resources.create({ type: 'guide', name: 'Bold' });

    await expect(
      client.assignments.assign({
        departureId: departure.id,
        resourceId: guide.id,
        startsAt: new Date(`${daysFromNow(40)}T00:00:00Z`),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: 'An assignment ends after it starts' });
  });
});
