import { describe, expect, it } from 'vite-plus/test';
import { changedFields } from '#/db/outbox.ts';
import { ALL, clientAs, eventsOf, newOrg, openDeparture, where } from '#/test/helpers.ts';

describe('team members are core members', () => {
  it('links a guide to one team member, and only people to members', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const guide = await client.resources.create({
      type: 'guide',
      name: 'Bold',
      userId: 'user-bold',
    });

    expect(guide.userId).toBe('user-bold');
    await expect(
      client.resources.create({ type: 'driver', name: 'Bold again', userId: 'user-bold' }),
    ).rejects.toMatchObject({ code: 'CONFLICT', data: { userId: 'user-bold' } });
    await expect(
      client.resources.create({ type: 'vehicle', name: 'Van', userId: 'user-van' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const freelancer = await client.resources.create({ type: 'guide', name: 'Saraa' });

    await expect(
      client.resources.update({ id: freelancer.id, userId: 'user-bold' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(client.resources.update({ id: guide.id, type: 'vehicle' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    const bold = clientAs(org, ALL, 'user-bold');

    const mine = await bold.resources.list({
      filter: where('subject.userId', 'me'),
    });

    expect(mine.items.map((row) => row.id)).toEqual([guide.id]);

    const myWeek = await bold.assignments.week({ filter: where('subject.userId', 'me') });

    expect(myWeek.items.map((row) => row.id)).toEqual([guide.id]);
  });

  it('assigns a task to a member, who sees it as theirs, and tells the departure', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    const task = await client.tasks.create({
      departureId: departure.id,
      title: 'Brief the guide',
      assigneeUserId: 'user-bold',
    });

    await client.tasks.update({ id: task.id, assigneeUserId: 'user-bold', notes: 'Call first' });

    const bold = clientAs(org, ALL, 'user-bold');

    await expect(bold.tasks.list({ mine: true })).resolves.toMatchObject([
      { id: task.id, assigneeUserId: 'user-bold' },
    ]);
    await expect(client.tasks.list({ mine: true })).resolves.toEqual([]);

    await client.tasks.update({ id: task.id, assigneeUserId: null });

    const assigned = (await eventsOf(org)).filter((event) => event.type === 'tms.task.assigned');

    expect(assigned).toMatchObject([
      {
        entity_type: 'tms.departure',
        entity_id: departure.id,
        summary: 'Assigned: Brief the guide',
        payload: { taskId: task.id, assigneeUserId: 'user-bold' },
      },
      { summary: 'Unassigned: Brief the guide', payload: { assigneeUserId: null } },
    ]);
  });

  it('reads a JSON field as unchanged when only its key order differs', () => {
    const before = { policy: [{ daysBefore: 30, refundPercent: 100 }], notes: 'a' };

    expect(changedFields(before, { policy: [{ refundPercent: 100, daysBefore: 30 }] })).toEqual([]);
    expect(changedFields(before, { policy: [{ refundPercent: 50, daysBefore: 30 }] })).toEqual([
      'policy',
    ]);
  });
});
