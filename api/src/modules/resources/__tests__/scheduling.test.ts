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
      message:
        'Not ready: Vehicle capacity drops to 2 during an assignment. Required capacity is 3.',
    });
    await client.assignments.assign({ departureId: departure.id, resourceId: second.id });
    await expect(client.operations.markReady({ id: departure.id })).resolves.toMatchObject({
      ready: true,
    });
  });

  it.each(['09:00', '10:00'])(
    'blocks sign-off when a second van starting at %s does not cover a short shift',
    async (secondStart) => {
      const client = clientAs(newOrg());
      const { departure } = await openDeparture(client, 10);

      const booking = await client.bookings.create({
        departureId: departure.id,
        passengers: people(3),
      });

      const first = await client.resources.create({ type: 'vehicle', name: 'Van A', capacity: 2 });
      const second = await client.resources.create({ type: 'vehicle', name: 'Van B', capacity: 2 });
      const time = (clock: string) => new Date(`${departure.startDate}T${clock}:00+08:00`);

      await client.settings.update({ timezone: 'Asia/Ulaanbaatar' });
      await client.bookings.confirm({ id: booking.id });
      await client.assignments.assign({
        departureId: departure.id,
        resourceId: first.id,
        startsAt: time('08:00'),
        endsAt: time('10:00'),
      });
      await client.assignments.assign({
        departureId: departure.id,
        resourceId: second.id,
        startsAt: time(secondStart),
        endsAt: time('12:00'),
      });

      await expect(client.operations.readiness({ id: departure.id })).resolves.toMatchObject({
        ready: false,
        blocking: [{ params: { seats: 2, confirmed: 3 } }],
      });
      await expect(client.operations.markReady({ id: departure.id })).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    },
  );

  it('warns about unassigned time and rechecks seat coverage when a signed-off departure starts', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(3),
    });

    const van = await client.resources.create({ type: 'vehicle', name: 'Van', capacity: 3 });

    const later = await client.resources.create({
      type: 'vehicle',
      name: 'Later van',
      capacity: 3,
    });

    const at = (clock: string) => new Date(`${departure.startDate}T${clock}:00Z`);

    await client.bookings.confirm({ id: booking.id });
    await client.assignments.assign({
      departureId: departure.id,
      resourceId: van.id,
      startsAt: at('08:00'),
      endsAt: at('10:00'),
    });
    await client.assignments.assign({
      departureId: departure.id,
      resourceId: later.id,
      startsAt: at('10:00'),
      endsAt: at('12:00'),
    });

    const ready = await client.operations.markReady({ id: departure.id });

    expect(ready.ready).toBe(true);
    expect(ready.warnings.map(({ reason }) => reason)).toContain(
      'Part of the departure has no vehicle assigned. Check whether transport is needed.',
    );
    await client.resources.update({ id: later.id, capacity: 2 });
    await expect(client.departures.start({ id: departure.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      message:
        'Not ready: Vehicle capacity drops to 2 during an assignment. Required capacity is 3.',
    });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      status: 'open',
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
