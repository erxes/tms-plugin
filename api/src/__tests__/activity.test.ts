import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { approvedCamp, enquiryFor, pricedDraft } from '#/test/sales.ts';
import { manifest } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const PAGES: Record<string, string> = {
  'tms.booking': 'bookings',
  'tms.departure': 'departures',
  'tms.tour': 'tours',
  'tms.supplier': 'suppliers',
  'tms.resource': 'resources',
  'tms.channel': 'channels',
  'tms.enquiry': 'enquiries',
};

const SLOT = /\{\{\s*(\w+)\s*\}\}/g;

/**
 * A summary as core's activity shows it in Mongolian: the plugin's sentence whose `{{slots}}`
 * the line fills, longest first, with the line's values; else the line as written.
 */
const mongolian = (sentences: Record<string, string>) => (line: string) => {
  const keys = Object.keys(sentences)
    .filter((key) => key.includes('{{'))
    .toSorted((a, b) => b.length - a.length);

  for (const key of keys) {
    const names = [...key.matchAll(SLOT)].map(([, name]) => name ?? '');

    const source = key
      .split(SLOT)
      .map((part, index) =>
        index % 2 ? '(.+?)' : part.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`),
      )
      .join('');

    const found = new RegExp(`^${source}$`, 's').exec(line);

    if (found) {
      return (sentences[key] ?? '').replaceAll(
        SLOT,
        (_slot, name: string) => found[names.indexOf(name) + 1] ?? '',
      );
    }
  }

  return line;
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

    const enquiry = await enquiryFor(client);

    await client.enquiries.setStatus({ id: enquiry.id, status: 'in_progress' });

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
    ).toEqual(['Added resource Bat', 'Changed the languages of Bat']);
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
      summary: 'Changed the payment terms of Gobi Camp',
      subject_id: supplier.companyId,
    });
  });

  it('words a tailor-made sale in Mongolian and English, from fixed sentences with data in their slots', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);

    await client.quotations.issue({ id: draft.id });
    await client.quotations.accept({ id: draft.id });

    const booking = await client.quotations.convert({
      quotationId: draft.id,
      startDate: daysFromNow(40),
      travellers: [{}, {}, {}],
    });

    const { translations } = PluginManifest.parse(manifest);
    const read = mongolian(translations?.mn ?? {});
    const reference = `E-${enquiry.number} · #1 · v1`;

    const lines = (await eventsOf(org))
      .filter((event) =>
        /^tms\.(enquiry|quotation|booking\.created|tour\.created|departure\.created)/.test(
          event.type,
        ),
      )
      .map((event) => event.summary ?? '');

    // English: the summary as written. Mongolian: core reads it back against the sentences.
    expect(lines).toEqual(
      expect.arrayContaining([
        `Enquiry E-${enquiry.number} · Saraa Bold received`,
        `Issued quotation ${reference}`,
        `Quotation ${reference} accepted`,
        `Booked quotation ${reference} as ${booking.number}`,
      ]),
    );
    expect(lines.map(read)).toEqual(
      expect.arrayContaining([
        `Хүсэлт E-${enquiry.number} · Saraa Bold ирсэн`,
        `Үнийн санал ${reference} илгээсэн`,
        `Үнийн санал ${reference} зөвшөөрөгдсөн`,
        `Үнийн санал ${reference}-г ${booking.number} захиалга болгосон`,
      ]),
    );
    // Every line of the sale reads in Mongolian: none is left as written.
    expect(lines.filter((line) => read(line) === line)).toEqual([]);
  });

  it("reads every line of the office's daily work in Mongolian, fields by their labels", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);

    // One field, then several; a resource, a channel switched off, a supplier, a listing.
    await client.tours.update({ id: tour.id, summary: 'Элс, хавцал' });
    await client.tours.update({ id: tour.id, terms: 'Нөхцөл', importantInfo: 'Анхаар' });

    const resource = await client.resources.create({ type: 'guide', name: 'Bat' });

    await client.resources.update({ id: resource.id, languages: ['en'] });

    const channel = await client.channels.create({ name: 'Website' });

    await client.channels.update({ id: channel.id, active: false });
    await client.channels.update({ id: channel.id, active: true });
    await approvedCamp(client);
    await client.listings.save({ channelId: channel.id, tourId: tour.id });

    // A booking confirmed, changed, a passenger taken off, then cancelled; the departure too.
    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await client.bookings.confirm({ id: booking.id });
    await client.bookings.update({ id: booking.id, notes: 'Late arrival' });

    const detail = await client.bookings.get({ id: booking.id });

    await client.passengers.remove({ id: detail.passengers[1]?.id ?? '' });
    await client.bookings.cancel({ id: booking.id, reason: 'Visa refused' });
    await client.departures.cancel({ id: departure.id, reason: 'Road closed' });

    const { translations } = PluginManifest.parse(manifest);
    const read = mongolian(translations?.mn ?? {});
    const lines = (await eventsOf(org)).map((event) => event.summary ?? '');

    expect(lines).toEqual(
      expect.arrayContaining([
        `Changed the short description of ${tour.name}`,
        `Changed 2 details of ${tour.name}`,
        'Switched off Website',
        `Changed the notes of ${booking.number}`,
      ]),
    );
    expect(lines.map(read)).toEqual(
      expect.arrayContaining([
        `${tour.name}: Товч тайлбар өөрчлөгдсөн`,
        `${tour.name}: 2 мэдээлэл өөрчлөгдсөн`,
        'Борлуулалтын суваг Website-г идэвхгүй болгосон',
        `${booking.number}: Тэмдэглэл өөрчлөгдсөн`,
      ]),
    );
    expect(lines.filter((line) => line && read(line) === line)).toEqual([]);
  });
});
