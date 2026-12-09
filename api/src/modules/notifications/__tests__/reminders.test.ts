import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { NOTIFY_JOB, REMIND_JOB } from '#/core.ts';
import { runCronJob, runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { addMember, sentNotifications, sentToCustomers } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const at = (hour: number) =>
  vi.setSystemTime(new Date(`${daysFromNow(0)}T${String(hour).padStart(2, '0')}:00:00Z`));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(12);
});

afterEach(() => {
  vi.useRealTimers();
});

const remind = async (org: string) => {
  await runCronJob(org, REMIND_JOB);

  return (await runQueuedJobs(org)).filter((job) => job.name === NOTIFY_JOB);
};

const sent = (org: string, kind: string) =>
  sentNotifications(org).filter((notification) => notification.kind === kind);

const told = (org: string, kind: string) =>
  sentToCustomers(org).filter((message) => message.kind === kind);

const confirmedBooking = async (org: string, startInDays: number) => {
  addMember(org, `owner-${org}`, 'owner');
  addMember(org, `sales-${org}`);

  const manager = clientAs(org);
  const { departure } = await openDeparture(manager, 10, startInDays);
  const customer = addCustomer(org, { firstName: 'Saraa' });

  const booking = await clientAs(org, undefined, `sales-${org}`).bookings.create({
    departureId: departure.id,
    customerId: customer.id,
    passengers: people(1),
  });

  await manager.bookings.confirm({ id: booking.id });

  return { manager, departure, customer, booking, sales: `sales-${org}` };
};

describe('reminders', () => {
  it('reminds the seller and the traveller once of an unpaid balance as the trip nears', async () => {
    const org = newOrg();
    const { customer, booking, sales } = await confirmedBooking(org, 10);

    await remind(org);

    expect(await remind(org)).toEqual([]);
    expect(sent(org, 'tms.booking.balance_due')).toEqual([
      expect.objectContaining({
        userIds: [sales],
        title: `Захиалга ${booking.number}: төлөх үлдэгдэлтэй`,
      }),
    ]);
    expect(told(org, 'tms.booking.balance_due')).toEqual([
      expect.objectContaining({
        customerIds: [customer.id],
        title: `${booking.number} захиалгын төлөх үлдэгдэл`,
      }),
    ]);
    expect(told(org, 'tms.booking.balance_due')[0]?.body).toContain('төлөх, эцсийн хугацаа');
  });

  it('sends only between 9:00 and 20:00 local time, and nothing for a cancelled booking', async () => {
    const org = newOrg();
    const { manager, booking } = await confirmedBooking(org, 10);

    at(6);
    await remind(org);
    at(21);
    await remind(org);

    expect(told(org, 'tms.booking.balance_due')).toEqual([]);

    await manager.bookings.cancel({ id: booking.id, reason: 'Changed plans' });
    at(10);
    await remind(org);

    expect(told(org, 'tms.booking.balance_due')).toEqual([]);
  });

  it('does not send again when the day count changes', async () => {
    const org = newOrg();
    const { manager } = await confirmedBooking(org, 10);

    await remind(org);

    const { notifications } = await manager.settings.get();

    await manager.settings.update({
      notifications: notifications.map((rule) =>
        rule.notice === 'tms.booking.balance_due' ? { ...rule, days: 12 } : rule,
      ),
    });
    await remind(org);

    expect(told(org, 'tms.booking.balance_due')).toHaveLength(1);
  });

  it('waits until the trip is within the chosen number of days', async () => {
    const org = newOrg();
    const { manager, customer } = await confirmedBooking(org, 20);

    await remind(org);

    expect(told(org, 'tms.booking.balance_due')).toEqual([]);

    const { notifications } = await manager.settings.get();

    await manager.settings.update({
      notifications: notifications.map((rule) =>
        rule.notice === 'tms.booking.balance_due' ? { ...rule, days: 21 } : rule,
      ),
    });
    await remind(org);

    expect(told(org, 'tms.booking.balance_due').map(({ customerIds }) => customerIds)).toEqual([
      [customer.id],
    ]);
  });

  it('tells travellers their trip starts soon', async () => {
    const org = newOrg();
    const { departure, customer } = await confirmedBooking(org, 2);

    await remind(org);

    expect(told(org, 'tms.departure.starting_soon')).toEqual([
      expect.objectContaining({ customerIds: [customer.id], entityId: departure.id }),
    ]);
  });

  it('warns managers once a departure close to its date is below its minimum', async () => {
    const org = newOrg();
    const { manager, departure } = await confirmedBooking(org, 5);

    await remind(org);

    expect(sent(org, 'tms.departure.below_minimum')).toEqual([]);

    await manager.departures.update({ id: departure.id, minParticipants: 4 });
    await remind(org);

    expect(sent(org, 'tms.departure.below_minimum')).toEqual([
      expect.objectContaining({
        userIds: [`owner-${org}`],
        title: `${departure.code} хуваарь доод тоондоо хүрээгүй: 4 аялагчаас 1`,
        link: `/tms/departures/${departure.id}`,
      }),
    ]);
  });
});
