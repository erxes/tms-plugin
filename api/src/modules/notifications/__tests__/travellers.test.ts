import { describe, expect, it } from 'vite-plus/test';
import { runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer, removeCustomer } from '#/test/fake-core.ts';
import { addMember, sentNotifications, sentToCustomers } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const told = (org: string, kind: string) =>
  sentToCustomers(org).filter((message) => message.kind === kind);

const bookedBy = async (org: string, firstName: string) => {
  const client = clientAs(org);
  const { departure } = await openDeparture(client);
  const customer = addCustomer(org, { firstName, primaryEmail: `${firstName}@example.com` });

  const booking = await client.bookings.create({
    departureId: departure.id,
    customerId: customer.id,
    passengers: people(2),
  });

  return { client, departure, customer, booking };
};

describe('traveller messages', () => {
  it('tells the traveller once, in their inbox only, when their booking is confirmed', async () => {
    const org = newOrg();
    const { client, customer, booking } = await bookedBy(org, 'saraa');

    await client.bookings.confirm({ id: booking.id });
    await runQueuedJobs(org);
    await runQueuedJobs(org, true);

    expect(told(org, 'tms.booking.confirmed')).toEqual([
      expect.objectContaining({
        customerIds: [customer.id],
        title: `Your booking ${booking.number} is confirmed`,
        channels: [],
        entityType: 'tms.booking',
        entityId: booking.id,
      }),
    ]);
    expect(told(org, 'tms.booking.confirmed')[0]).not.toHaveProperty('portalId');
  });

  it('tells a traveller on the portal of the channel they booked on', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);

    const channel = await client.channels.create({
      name: 'Website',
      kind: 'website',
      portal: { kind: 'new', name: 'Website', origins: [] },
    });

    const customer = addCustomer(org, { firstName: 'Nomin', primaryEmail: 'nomin@example.com' });

    await client.listings.save({ channelId: channel.id, tourId: tour.id });

    const booking = await client.bookings.create({
      departureId: departure.id,
      channelId: channel.id,
      customerId: customer.id,
      passengers: people(1),
    });

    await client.bookings.confirm({ id: booking.id });
    await runQueuedJobs(org);

    expect(told(org, 'tms.booking.confirmed')).toEqual([
      expect.objectContaining({ customerIds: [customer.id], portalId: channel.portalId }),
    ]);
  });

  it('also texts when SMS is picked, and tells no traveller once it is turned off', async () => {
    const org = newOrg();
    const { client, booking } = await bookedBy(org, 'bold');
    const { notifications } = await client.settings.get();

    const confirmedRule = (change: Partial<(typeof notifications)[number]>) =>
      notifications.map((rule) =>
        rule.notice === 'tms.booking.confirmed' ? { ...rule, ...change } : rule,
      );

    await client.settings.update({ notifications: confirmedRule({ travellerChannels: ['sms'] }) });
    await client.bookings.confirm({ id: booking.id });
    await runQueuedJobs(org);

    expect(told(org, 'tms.booking.confirmed').map(({ channels }) => channels)).toEqual([['sms']]);

    const other = await bookedBy(org, 'tuya');

    await client.settings.update({ notifications: confirmedRule({ travellerOn: false }) });
    await client.bookings.confirm({ id: other.booking.id });
    await runQueuedJobs(org);

    expect(told(org, 'tms.booking.confirmed')).toHaveLength(1);
  });

  it('refuses traveller messages on a notice only the team gets', async () => {
    const client = clientAs(newOrg());
    const { notifications } = await client.settings.get();

    await expect(
      client.settings.update({
        notifications: notifications.map((rule) =>
          rule.notice === 'tms.task.assigned' ? { ...rule, travellerOn: true } : rule,
        ),
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('tells each traveller their booking is cancelled when the departure is, and the team once', async () => {
    const org = newOrg();

    addMember(org, `owner-${org}`, 'owner');

    const { client, departure, customer, booking } = await bookedBy(org, 'anu');
    const second = addCustomer(org, { firstName: 'Dulmaa' });

    const other = await client.bookings.create({
      departureId: departure.id,
      customerId: second.id,
      passengers: people(1),
    });

    await client.departures.cancel({ id: departure.id, reason: 'Road closed' });
    await runQueuedJobs(org);

    expect(
      told(org, 'tms.booking.cancelled').map(({ customerIds, title }) => [customerIds, title]),
    ).toEqual([
      [[customer.id], `Your booking ${booking.number} is cancelled`],
      [[second.id], `Your booking ${other.number} is cancelled`],
    ]);
    expect(sentNotifications(org).map(({ kind }) => kind)).not.toContain('tms.booking.cancelled');
    expect(sentNotifications(org).map(({ kind }) => kind)).toContain('tms.departure.cancelled');
  });

  it('tells travellers still going about new dates, not those who cancelled', async () => {
    const org = newOrg();
    const { client, departure, customer } = await bookedBy(org, 'naraa');
    const gone = addCustomer(org, { firstName: 'Gone' });

    const cancelled = await client.bookings.create({
      departureId: departure.id,
      customerId: gone.id,
      passengers: people(1),
    });

    await client.bookings.cancel({ id: cancelled.id, reason: 'Changed plans' });
    await client.departures.update({ id: departure.id, startDate: daysFromNow(40) });
    await runQueuedJobs(org);

    expect(told(org, 'tms.departure.rescheduled')).toEqual([
      expect.objectContaining({ customerIds: [customer.id], entityId: departure.id }),
    ]);
  });

  it('still tells the others when one traveller was deleted in core', async () => {
    const org = newOrg();
    const { client, departure, customer } = await bookedBy(org, 'oyun');
    const deleted = addCustomer(org, { firstName: 'Deleted' });

    await client.bookings.create({
      departureId: departure.id,
      customerId: deleted.id,
      passengers: people(1),
    });
    removeCustomer(org, deleted.id);
    await client.departures.update({ id: departure.id, startDate: daysFromNow(40) });
    await runQueuedJobs(org);

    expect(told(org, 'tms.departure.rescheduled').map(({ customerIds }) => customerIds)).toEqual([
      [customer.id],
    ]);
  });
});
