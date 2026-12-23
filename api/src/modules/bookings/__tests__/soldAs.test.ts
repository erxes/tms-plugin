import { describe, expect, it } from 'vite-plus/test';
import { runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { coreInvoices } from '#/test/fake-payments.ts';
import { sentToCustomers } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const told = (org: string, kind: string) =>
  sentToCustomers(org).filter((message) => message.kind === kind);

describe('a booking names its tour as it was sold', () => {
  it('in lists, traveller messages and invoices, after the tour is renamed and republished', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);
    const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: 'saraa@example.com' });

    const sold = await client.bookings.create({
      departureId: departure.id,
      customerId: customer.id,
      passengers: people(2),
    });

    await client.tours.update({ id: tour.id, name: 'Gobi, renamed' });
    await client.tours.publishChanges({ id: tour.id });

    await expect(client.bookings.get({ id: sold.id })).resolves.toMatchObject({
      tourName: 'Gobi in three days',
    });

    // Its confirmation and its invoice say what was sold.
    await client.bookings.confirm({ id: sold.id });
    await runQueuedJobs(org);
    await runQueuedJobs(org, true);
    expect(told(org, 'tms.booking.confirmed')[0]?.body).toContain('Gobi in three days');

    await client.payments.request({ bookingId: sold.id, amount: 100_000 });
    expect(coreInvoices(org).at(-1)?.lines[0]?.name).toBe(`Gobi in three days · ${sold.number}`);

    // A booking made after the new version is sold under its name.
    const later = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await expect(client.bookings.get({ id: later.id })).resolves.toMatchObject({
      tourName: 'Gobi, renamed',
    });
  });

  it('keeps the name at each sale across channel pages and invoices', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client);
    const { id: channelId } = await client.channels.create({ name: 'Partner', kind: 'agent' });

    await client.listings.save({ channelId, tourId: tour.id });

    const sell = async () => {
      const booking = await client.bookings.create({
        channelId,
        departureId: departure.id,
        passengers: people(1),
      });

      await client.payments.request({ bookingId: booking.id, amount: 100_000 });

      return booking.id;
    };

    const first = await sell();

    await client.tours.update({ id: tour.id, name: 'Second name' });
    await client.tours.publishChanges({ id: tour.id });

    const second = await sell();

    await client.tours.update({ id: tour.id, name: 'Third name' });
    await client.tours.publishChanges({ id: tour.id });

    const third = await sell();
    const page = await client.bookings.list({ channelId, limit: 2 });

    expect(page.items).toMatchObject([
      { id: third, tourName: 'Third name' },
      { id: second, tourName: 'Second name' },
    ]);
    expect(page.nextCursor).toBeTruthy();
    await expect(
      client.bookings.list({ channelId, limit: 2, cursor: page.nextCursor ?? undefined }),
    ).resolves.toMatchObject({
      items: [{ id: first, tourName: tour.name }],
      nextCursor: null,
    });
    await expect(client.payments.listAll({ channelId })).resolves.toMatchObject({
      items: [
        { bookingId: third, tourName: 'Third name' },
        { bookingId: second, tourName: 'Second name' },
        { bookingId: first, tourName: tour.name },
      ],
    });
  });

  it('never tells travellers about a name staff have not published', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);
    const customer = addCustomer(org, { firstName: 'Bold', primaryEmail: 'bold@example.com' });

    await client.bookings.create({
      departureId: departure.id,
      customerId: customer.id,
      passengers: people(1),
    });
    await client.tours.update({ id: tour.id, name: 'Draft name, not published' });
    await client.departures.update({ id: departure.id, startDate: daysFromNow(40) });
    await runQueuedJobs(org);

    const [message] = told(org, 'tms.departure.rescheduled');

    expect(message?.title).toContain('Gobi in three days');
    expect(JSON.stringify(message)).not.toContain('Draft name');
  });
});
