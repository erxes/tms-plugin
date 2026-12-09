import { describe, expect, it } from 'vite-plus/test';
import { NOTIFY_JOB } from '#/core.ts';
import { runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addMember, sentNotifications, setNotificationsDown } from '#/test/fake-team.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const notifyAnswers = async (org: string, again = false) =>
  (await runQueuedJobs(org, again))
    .filter((job) => job.name === NOTIFY_JOB)
    .map(({ status }) => status);

const team = (org: string) => {
  addMember(org, `owner-${org}`, 'owner');
  addMember(org, `admin-${org}`, 'admin');
  addMember(org, `sales-${org}`);
  addMember(org, `guide-${org}`);
  addMember(org, `gone-${org}`, 'admin', false);

  return {
    owner: `owner-${org}`,
    admin: `admin-${org}`,
    sales: `sales-${org}`,
    guide: `guide-${org}`,
  };
};

const sent = (org: string, kind: string) =>
  sentNotifications(org).filter((notification) => notification.kind === kind);

describe('team notifications', () => {
  it('tells owners and admins about a new booking, opening it, but not the member who made it', async () => {
    const org = newOrg();
    const ids = team(org);
    const manager = clientAs(org);
    const { departure } = await openDeparture(manager);

    const booking = await clientAs(org, undefined, ids.sales).bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await runQueuedJobs(org);

    expect(sent(org, 'tms.booking.created')).toEqual([
      expect.objectContaining({
        userIds: [ids.owner, ids.admin],
        title: `Шинэ захиалга ${booking.number}`,
        link: `/tms/bookings/${booking.id}`,
        actorUserId: ids.sales,
      }),
    ]);
  });

  it('sends to the people picked for it, and nothing once it is turned off', async () => {
    const org = newOrg();
    const ids = team(org);
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const { notifications } = await client.settings.get();

    await client.settings.update({
      notifications: notifications.map((rule) =>
        rule.notice === 'tms.booking.created' ? { ...rule, roles: [], userIds: [ids.guide] } : rule,
      ),
    });
    await client.bookings.create({ departureId: departure.id, passengers: people(1) });
    await runQueuedJobs(org);

    expect(sent(org, 'tms.booking.created').map(({ userIds }) => userIds)).toEqual([[ids.guide]]);

    await client.settings.update({
      notifications: notifications.map((rule) =>
        rule.notice === 'tms.booking.created' ? { ...rule, on: false } : rule,
      ),
    });
    await client.bookings.create({ departureId: departure.id, passengers: people(1) });

    await runQueuedJobs(org);
    expect(sent(org, 'tms.booking.created')).toHaveLength(1);
  });

  it('sends once when core delivers the job again', async () => {
    const org = newOrg();

    team(org);

    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    await client.bookings.create({ departureId: departure.id, passengers: people(1) });
    await runQueuedJobs(org);
    await runQueuedJobs(org, true);

    expect(sent(org, 'tms.booking.created')).toHaveLength(1);
  });

  it('books even while notifications fail, and sends them when core is back', async () => {
    const org = newOrg();

    team(org);

    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    await runQueuedJobs(org);
    setNotificationsDown(org, true);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    expect(booking.status).toBe('on_hold');
    expect(await notifyAnswers(org)).toContain(500);

    setNotificationsDown(org, false);

    expect(await notifyAnswers(org, true)).not.toContain(500);
    expect(sent(org, 'tms.booking.created')).toHaveLength(1);
  });

  it('tells managers when confirmed seats fill a departure, and again after it grows', async () => {
    const org = newOrg();
    const ids = team(org);
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 3);

    const confirmed = async (count: number) => {
      const booking = await client.bookings.create({
        departureId: departure.id,
        passengers: people(count),
      });

      await client.bookings.confirm({ id: booking.id });
      await runQueuedJobs(org);
    };

    await confirmed(1);

    expect(sent(org, 'tms.departure.almost_full')).toEqual([
      expect.objectContaining({
        userIds: [ids.owner, ids.admin],
        title: `${departure.code} хуваарь бараг дүүрсэн: 2 суудал үлдсэн`,
      }),
    ]);

    await confirmed(2);

    expect(sent(org, 'tms.departure.sold_out')).toEqual([
      expect.objectContaining({ title: `${departure.code} хуваарь дүүрсэн` }),
    ]);
    expect(sent(org, 'tms.departure.almost_full')).toHaveLength(1);

    await client.departures.setCapacity({ id: departure.id, capacity: 4 });
    await confirmed(1);

    expect(sent(org, 'tms.departure.sold_out')).toHaveLength(2);
  });

  it('tells a member about the task given to them', async () => {
    const org = newOrg();
    const ids = team(org);
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    await client.tasks.create({
      departureId: departure.id,
      title: 'Book the ger camp',
      assigneeUserId: ids.guide,
    });
    await runQueuedJobs(org);

    expect(sent(org, 'tms.task.assigned')).toEqual([
      expect.objectContaining({
        userIds: [ids.guide],
        title: 'Танд оногдсон ажил: Book the ger camp',
        link: `/tms/departures/${departure.id}`,
      }),
    ]);
  });
});
