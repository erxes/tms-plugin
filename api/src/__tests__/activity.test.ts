import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const PAGES: Record<string, string> = {
  'tms.booking': 'bookings',
  'tms.departure': 'departures',
  'tms.tour': 'tours',
  'tms.supplier': 'suppliers',
  'tms.resource': 'resources',
  'tms.channel': 'channels',
};

describe('activity', () => {
  it("puts every event on a declared record's timeline, with a line and a link", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await client.passengers.add({ bookingId: booking.id, firstName: 'Od' });
    await client.bookings.update({ id: booking.id, notes: 'Window seats' });
    await client.bookings.confirm({ id: booking.id });

    const supplier = await client.suppliers.create({ name: 'Gobi Camp' });

    await client.suppliers.update({ id: supplier.id, paymentTerms: '30 days' });
    await client.suppliers.setStatus({ id: supplier.id, status: 'approved' });

    const resource = await client.resources.create({ type: 'guide', name: 'Bat' });

    await client.resources.update({ id: resource.id, languages: ['en'] });

    const channel = await client.channels.create({ name: 'Website' });

    await client.channels.update({ id: channel.id, active: false });
    await client.listings.save({ channelId: channel.id, tourId: tour.id });

    const events = await eventsOf(org);
    const timelines = new Set(manifest.timelines.map((timeline) => timeline.type));
    const looks = new Set(manifest.activityTypes.map((look) => look.type));

    expect(new Set(events.map((event) => event.entity_type))).toEqual(timelines);

    for (const event of events) {
      expect(looks).toContain(event.type);
      expect(event.summary).toMatch(/\w/);
      expect(event.link).toBe(`/tms/${PAGES[event.entity_type ?? '']}/${event.entity_id}`);
    }

    expect(
      events.filter((event) => event.entity_id === resource.id).map((event) => event.summary),
    ).toEqual(['Added Bat', 'Changed languages of Bat']);
  });

  it('gives automations every event with the data it carries, in a manifest core accepts', () => {
    const { events = [] } = PluginManifest.parse(manifest);

    expect(events.map((event) => event.type)).toEqual(
      manifest.activityTypes.map((look) => look.type),
    );
    expect(events.filter((event) => !event.fields?.length)).toEqual([]);
  });

  it("tells the booker's timeline what happened to the booking, in words", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);
    const saraa = addCustomer(org, { firstName: 'Saraa', primaryPhone: '99445566' });

    const booking = await client.bookings.create({
      departureId: departure.id,
      customerId: saraa.id,
      passengers: [{ customerId: saraa.id }],
    });

    await client.passengers.add({ bookingId: booking.id, firstName: 'Od', lastName: 'Bat' });
    await client.bookings.confirm({ id: booking.id });

    const onBooking = (await eventsOf(org)).filter((event) => event.entity_id === booking.id);

    expect(onBooking.map((event) => [event.type, event.summary])).toEqual([
      ['tms.booking.created', expect.stringContaining('Booked')],
      ['tms.booking.passenger_added', `Added Od Bat to booking ${booking.number}`],
      ['tms.booking.confirmed', `Confirmed booking ${booking.number}`],
    ]);
    expect(onBooking.every((event) => event.subject_type === 'customer')).toBe(true);
    expect(onBooking.every((event) => event.subject_id === saraa.id)).toBe(true);
  });

  it("puts a supplier's changes on its company's timeline and names only what changed", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const supplier = await client.suppliers.create({ name: 'Gobi Camp', type: 'Hotel' });

    await client.suppliers.update({ id: supplier.id, type: 'Hotel', paymentTerms: '30 days' });

    const [created, changed] = await eventsOf(org);

    expect(created).toMatchObject({ subject_type: 'company', subject_id: supplier.companyId });
    expect(changed).toMatchObject({
      type: 'tms.supplier.updated',
      summary: 'Changed payment terms of Gobi Camp',
      subject_id: supplier.companyId,
    });
  });
});
