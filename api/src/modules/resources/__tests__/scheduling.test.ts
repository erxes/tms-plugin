import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('vehicles and rescheduling', () => {
  it('counts the seats of all vehicles together before a departure is ready', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(3),
    });

    await client.bookings.confirm({ id: booking.id });

    const first = await client.resources.create({ type: 'vehicle', name: 'Van A', capacity: 2 });
    const second = await client.resources.create({ type: 'vehicle', name: 'Van B', capacity: 2 });

    await client.assignments.assign({ departureId: departure.id, resourceId: first.id });
    await expect(client.operations.markReady({ id: departure.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { blocking: ['Vehicles seat 2 for 3 passengers'] },
    });
    await client.assignments.assign({ departureId: departure.id, resourceId: second.id });
    await expect(client.operations.markReady({ id: departure.id })).resolves.toMatchObject({
      ready: true,
    });
  });

  it('moves guides with a rescheduled departure, in the time zone, unless they are busy then', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client, 10);

    const other = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(50),
      capacity: 10,
    });

    const guide = await client.resources.create({ type: 'guide', name: 'Saraa' });

    await expect(client.settings.update({ timezone: 'Mars/Olympus' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await client.settings.update({ timezone: 'Asia/Ulaanbaatar' });
    await client.assignments.assign({ departureId: departure.id, resourceId: guide.id });
    await client.assignments.assign({ departureId: other.id, resourceId: guide.id });
    await expect(
      client.departures.update({ id: departure.id, startDate: daysFromNow(51) }),
    ).rejects.toMatchObject({ data: { code: 'RESOURCE_CONFLICT', departureId: other.id } });
    await client.departures.update({ id: departure.id, startDate: daysFromNow(40) });

    const [moved] = await client.assignments.list({ departureId: departure.id });

    expect(moved?.startsAt.toISOString()).toBe(`${daysFromNow(39)}T16:00:00.000Z`);
    expect(moved?.endsAt.toISOString()).toBe(`${daysFromNow(42)}T15:59:59.000Z`);
    expect(
      (await eventsOf(org)).filter((event) => event.type === 'tms.departure.updated'),
    ).toMatchObject([{ payload: { movedAssignments: 1 } }]);
  });
});
