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
