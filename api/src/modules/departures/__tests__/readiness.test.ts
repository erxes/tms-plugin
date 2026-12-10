import { describe, expect, it } from 'vite-plus/test';
import { english } from '#/modules/shared.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('departure readiness', () => {
  it('says a departure can be marked ready once nothing blocks it', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 5);
    const checklist = await client.tasks.addChecklist({ departureId: departure.id });

    const before = await client.operations.readiness({ id: departure.id });

    expect(before.ready).toBe(false);
    expect(before.blocking.map((note) => english(note))).toEqual([
      '5 of 5 checklist tasks are open',
    ]);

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

    const readiness = await client.operations.readiness({ id: departure.id });

    expect(readiness.blocking.map((note) => english(note))).toEqual([
      '1 of 5 checklist tasks is open',
      'Vehicle capacity drops to 0 during an assignment. Required capacity is 1.',
    ]);
    expect(readiness.warnings.map((note) => english(note))).toEqual([
      '1 confirmed passenger, below the minimum of 2',
      'No guide assigned',
    ]);
  });
});
