import { describe, expect, it } from 'vite-plus/test';
import {
  auditOf,
  clientAs,
  daysFromNow,
  eventsOf,
  newOrg,
  openDeparture,
  people,
} from '#/test/helpers.ts';

describe('tours and departures', () => {
  it('publishes a tour only when it is complete', async () => {
    const client = clientAs(newOrg());

    const tour = await client.tours.create({
      code: 'UB1',
      name: 'City day',
      durationDays: 2,
      currency: 'MNT',
    });

    await expect(
      client.tours.setStatus({ id: tour.id, status: 'published' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { missing: ['a description', 'a published itinerary', 'an adult price'] },
    });

    const draft = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Museums' }] });
    await expect(client.itineraries.publish({ id: draft.id })).rejects.toMatchObject({
      data: { missing: [2] },
    });
    await expect(
      client.tours.create({ code: 'ub1', name: 'Twin', durationDays: 1, currency: 'MNT' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('versions itineraries: a published one never changes, a departure keeps its version', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client);
    const [v1] = await client.itineraries.list({ tourId: tour.id });

    expect(departure.itineraryId).toBe(v1?.id);
    await expect(client.itineraries.saveDays({ id: v1?.id ?? '', days: [] })).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );

    const v2 = await client.itineraries.createDraft({ tourId: tour.id });

    expect(v2.version).toBe(2);
    await expect(client.itineraries.get({ id: v2.id })).resolves.toMatchObject({
      days: [{ dayNumber: 1 }, { dayNumber: 2 }, { dayNumber: 3 }],
    });
    await client.itineraries.publish({ id: v2.id });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      itineraryId: v1?.id,
    });
  });

  it('numbers departures and never lets capacity fall below the seats taken', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 5);

    const twin = await client.departures.create({
      tourId: tour.id,
      startDate: departure.startDate,
      capacity: 5,
    });

    expect(twin.code).toBe(`${departure.code}-2`);
    expect(twin.endDate).toBe(departure.endDate);

    await client.bookings.create({ departureId: departure.id, passengers: people(3) });
    await expect(
      client.departures.setCapacity({ id: departure.id, capacity: 2 }),
    ).rejects.toMatchObject({ data: { taken: 3 } });
    await expect(
      client.departures.setCapacity({ id: departure.id, capacity: 3 }),
    ).resolves.toMatchObject({ availableSeats: 0 });
  });

  it('stops sales when closed and after the cutoff', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5);
    const held = await client.bookings.create({ departureId: departure.id, passengers: people(1) });

    await client.departures.close({ id: departure.id });
    await expect(
      client.bookings.create({ departureId: departure.id, passengers: people(1) }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Seats held before closing can still be confirmed.
    await expect(client.bookings.confirm({ id: held.id })).resolves.toMatchObject({
      status: 'confirmed',
    });

    await client.departures.open({ id: departure.id });
    await client.departures.update({
      id: departure.id,
      bookingCutoff: new Date(Date.now() - 60_000),
    });
    await expect(
      client.holds.create({ departureId: departure.id, seats: 1 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('cancels a departure with its bookings', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 5);

    const confirmed = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    const held = await client.bookings.create({ departureId: departure.id, passengers: people(1) });

    await client.bookings.confirm({ id: confirmed.id });

    const cancelled = await client.departures.cancel({ id: departure.id, reason: 'Road closed' });

    expect(cancelled).toMatchObject({
      status: 'cancelled',
      confirmedSeats: 0,
      heldSeats: 0,
      cancelReason: 'Road closed',
    });
    expect(cancelled.cancelledBookings.toSorted()).toEqual([confirmed.id, held.id].toSorted());
    await expect(client.bookings.get({ id: held.id })).resolves.toMatchObject({
      status: 'cancelled',
    });
    expect(
      (await eventsOf(org)).filter((event) => event.type === 'tms.booking.cancelled'),
    ).toHaveLength(2);
    expect((await auditOf(org)).map((entry) => entry.action)).toContain('tms.departure.cancelled');
  });

  it('runs a departure: readiness, start, attendance and completion', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5, 1);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    const unpaid = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await client.bookings.confirm({ id: booking.id });

    const checklist = await client.tasks.addChecklist({ departureId: departure.id });

    await expect(client.departures.start({ id: departure.id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(client.operations.markReady({ id: departure.id })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    for (const task of checklist) await client.tasks.update({ id: task.id, status: 'completed' });

    const ready = await client.operations.markReady({ id: departure.id });

    expect(ready).toMatchObject({ ready: true, blocking: [], warnings: ['No guide assigned'] });
    await expect(client.departures.start({ id: departure.id })).resolves.toMatchObject({
      status: 'in_progress',
    });
    await expect(client.bookings.get({ id: unpaid.id })).resolves.toMatchObject({
      status: 'cancelled',
    });

    const { passengers } = await client.operations.manifest({ departureId: departure.id });

    expect(passengers).toHaveLength(2);
    await client.operations.attendance({
      passengerIds: passengers.map((p) => p.id),
      attendance: 'no_show',
    });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'no_show',
    });
    await client.operations.attendance({
      passengerIds: [passengers[0]?.id ?? ''],
      attendance: 'checked_in',
    });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'in_progress',
    });
    await expect(client.departures.complete({ id: departure.id })).resolves.toMatchObject({
      status: 'completed',
    });
    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'completed',
    });
  });

  it('says a departure can be marked ready once nothing blocks it', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5);
    const checklist = await client.tasks.addChecklist({ departureId: departure.id });

    await expect(client.operations.readiness({ id: departure.id })).resolves.toMatchObject({
      ready: false,
      blocking: ['5 of 5 checklist tasks are open'],
    });

    for (const task of checklist) await client.tasks.update({ id: task.id, status: 'completed' });

    await expect(client.operations.readiness({ id: departure.id })).resolves.toMatchObject({
      ready: true,
      blocking: [],
      departure: { readyAt: null },
    });
  });

  it('counts one of a thing in the singular when it says what stops a departure', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const van = await client.resources.create({ type: 'vehicle', name: 'Van' });
    const [, ...rest] = await client.tasks.addChecklist({ departureId: departure.id });

    await client.bookings.confirm({ id: booking.id });
    await client.departures.update({ id: departure.id, minParticipants: 2 });
    await client.assignments.assign({ departureId: departure.id, resourceId: van.id });

    for (const task of rest) await client.tasks.update({ id: task.id, status: 'completed' });

    await expect(client.operations.readiness({ id: departure.id })).resolves.toMatchObject({
      blocking: ['1 of 5 checklist tasks is open'],
      warnings: [
        '1 confirmed passenger, below the minimum of 2',
        'No guide assigned',
        'Vehicles seat 0 for 1 passenger',
      ],
    });
  });

  it('adds the standard checklist once, however often it is asked', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5);
    const first = await client.tasks.addChecklist({ departureId: departure.id });
    const again = await client.tasks.addChecklist({ departureId: departure.id });

    expect(again.map((task) => task.id).toSorted()).toEqual(
      first.map((task) => task.id).toSorted(),
    );
    await expect(client.tasks.list({ departureId: departure.id })).resolves.toHaveLength(5);
    await expect(client.operations.readiness({ id: departure.id })).resolves.toMatchObject({
      checklist: { total: 5, done: 0 },
    });
  });

  it('checks passengers in and marks no-shows only once the departure has started', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5, 240);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await client.bookings.confirm({ id: booking.id });

    const { passengers } = await client.operations.manifest({ departureId: departure.id });
    const passengerIds = passengers.map((p) => p.id);

    for (const attendance of ['no_show', 'checked_in'] as const) {
      await expect(
        client.operations.attendance({ passengerIds, attendance }),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        message: `${departure.code} is open. Check in and no-show open once it starts`,
      });
    }

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
    await expect(client.operations.manifest({ departureId: departure.id })).resolves.toMatchObject({
      passengers: [{ attendance: 'expected' }, { attendance: 'expected' }],
    });
  });

  it('moves a booking to another departure of the tour', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 5);

    const later = await client.departures.create({
      tourId: tour.id,
      startDate: daysFromNow(60),
      capacity: 1,
    });

    await client.departures.open({ id: later.id });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await expect(
      client.bookings.changeDeparture({ id: booking.id, departureId: later.id }),
    ).resolves.toMatchObject({
      departureId: later.id,
      status: 'on_hold',
    });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      heldSeats: 0,
    });
    await expect(client.departures.get({ id: later.id })).resolves.toMatchObject({
      heldSeats: 1,
      availableSeats: 0,
    });
  });

  it('changes only what an edit of a tour, a departure or a price sends', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client, 10);

    await expect(client.tours.update({ id: tour.id, name: 'Gobi' })).resolves.toMatchObject({
      name: 'Gobi',
      description: 'Dunes, canyons and a night in a ger.',
      cancellationPolicy: [
        { daysBefore: 30, refundPercent: 100 },
        { daysBefore: 7, refundPercent: 50 },
      ],
    });

    await client.departures.update({ id: departure.id, minParticipants: 4, notes: 'Bring boots' });
    await expect(
      client.departures.update({ id: departure.id, departureTime: '08:30' }),
    ).resolves.toMatchObject({ departureTime: '08:30', minParticipants: 4, notes: 'Bring boots' });

    const adult = (await client.prices.list({ tourId: tour.id })).find(
      (price) => price.singleSupplement > 0,
    );

    await expect(
      client.prices.update({ id: adult?.id ?? '', amount: 1_100_000 }),
    ).resolves.toMatchObject({
      amount: 1_100_000,
      singleSupplement: adult?.singleSupplement,
      minPassengers: adult?.minPassengers,
      passengerType: 'adult',
    });
  });
});
