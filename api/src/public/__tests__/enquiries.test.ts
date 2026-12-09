import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { LIMITS } from '#/public/http.ts';
import { auditOf, clientAs, eventsOf } from '#/test/helpers.ts';
import { channelOnPortal, shop, tokens, usePortalApi } from './portal.ts';

const { call, plans } = usePortalApi();

const enabled = ['catalog:read', 'enquiries:write'] as const;

const withEnquiries = async () => {
  const site = await shop();

  await site.client.channels.update({ id: site.channel.id, portalScopes: [...enabled] });
  await site.client.tours.update({ id: site.tour.id, scheduling: 'on_request' });

  return site;
};

const request = (tourId: string) => ({
  tourId,
  requestId: randomUUID(),
  name: 'Synthetic traveller',
  email: 'traveller@example.test',
  phone: '+976 9911 2233',
  travellers: 3,
  travelDate: '2099-06-12',
  message: 'A quiet route, please',
});

describe('website enquiry intake', () => {
  it('hides intake and refuses submissions on a read-only plan', async () => {
    const { org, key, tour, client } = await withEnquiries();

    plans.set(org, { tier: 'pro', access: 'read_only', saas: false, bundles: [] });

    expect((await call(key, 'GET', '/site')).body).toMatchObject({ takesEnquiries: false });
    expect((await call(key, 'POST', '/enquiries', request(tour.id))).status).toBe(403);
    expect((await client.enquiries.list({})).items).toEqual([]);
  });

  it('deduplicates concurrent requests and sends only the acknowledgement to the portal', async () => {
    const { org, client, key, tour, channel } = await withEnquiries();
    const draft = request(tour.id);

    expect((await call(key, 'GET', '/site')).body).toMatchObject({
      takesEnquiries: true,
      booksOnline: false,
    });
    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      enquiryEligible: true,
    });

    const replies = await Promise.all([
      call(key, 'POST', '/enquiries', draft),
      call(key, 'POST', '/enquiries', draft),
    ]);

    expect(replies).toEqual(replies.map(() => ({ status: 200, body: { received: true } })));
    expect((await call(key, 'POST', '/enquiries', { ...draft, travellers: 4 })).status).toBe(409);

    const { items } = await client.enquiries.list({});

    expect(items).toHaveLength(1);
    const id = items[0]?.id ?? '';

    const staff = clientAs(org, [PERMISSIONS.enquiryView]);

    expect(await staff.enquiries.get({ id })).toMatchObject({
      status: 'new',
      tourId: tour.id,
      channelId: channel.id,
      channelName: channel.name,
      tourName: tour.name,
      contactName: draft.name,
      contactEmail: draft.email,
      contactPhone: '+97699112233',
      travelFrom: draft.travelDate,
      adults: 3,
      specialRequests: draft.message,
    });
    await expect(clientAs(org, []).enquiries.get({ id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(clientAs('other-org').enquiries.get({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(
      (await eventsOf(org)).filter((event) => event.type === 'tms.enquiry.created'),
    ).toHaveLength(1);
    expect(
      (await auditOf(org)).filter((entry) => entry.action === 'tms.enquiry.created'),
    ).toHaveLength(1);
    expect((await client.bookings.list({})).items).toEqual([]);

    const quotation = await client.quotations.create({ enquiryId: id });

    expect(quotation).toMatchObject({ status: 'draft', enquiryId: id, adults: 3 });
    expect(quotation.days).toHaveLength(3);
    expect(await client.enquiries.get({ id })).toMatchObject({ status: 'in_progress' });
  });

  it('validates contact, date, party size, and excludes private data fields', async () => {
    const { key, tour, client } = await withEnquiries();

    for (const fields of [
      { email: undefined, phone: undefined },
      { email: 'not-an-email' },
      { phone: 'abc' },
      { travelDate: '2000-01-01' },
      { travellers: 2.5 },
      { customerId: 'customer-from-the-browser' },
    ]) {
      const response = await call(key, 'POST', '/enquiries', { ...request(tour.id), ...fields });

      expect(response.status).toBe(400);
    }

    expect((await client.enquiries.list({})).items).toEqual([]);
  });

  it('accepts phone-only requests and limits intake per visitor', async () => {
    const { key, tour, client } = await withEnquiries();

    for (let i = 0; i < LIMITS.enquiries; i += 1) {
      const response = await call(key, 'POST', '/enquiries', {
        ...request(tour.id),
        email: undefined,
      });

      expect(response.status).toBe(200);
    }

    expect((await call(key, 'POST', '/enquiries', request(tour.id))).status).toBe(429);
    expect((await client.enquiries.list({})).items).toHaveLength(LIMITS.enquiries);
  });

  it('rejects tours outside this catalogue and channels without the proper server scope', async () => {
    const { org, key, tour, departure, client, portalId } = await withEnquiries();
    const rival = await withEnquiries();
    const unlisted = await channelOnPortal(org, client, 'Other site', [...enabled]);
    const disabled = await channelOnPortal(org, client, 'Read only');

    const browser = await tokens().portal(org, portalId, 'browser-enquiries', '15m', {
      kind: 'publishable',
    });

    expect((await call(rival.key, 'POST', '/enquiries', request(tour.id))).status).toBe(404);
    expect((await call(unlisted.key, 'POST', '/enquiries', request(tour.id))).status).toBe(404);
    expect((await call(disabled.key, 'POST', '/enquiries', request(tour.id))).status).toBe(403);
    expect((await call(browser, 'POST', '/enquiries', request(tour.id))).status).toBe(403);

    await client.tours.update({ id: tour.id, scheduling: 'scheduled' });
    expect((await call(key, 'POST', '/enquiries', request(tour.id))).status).toBe(404);
    await client.tours.update({ id: tour.id, scheduling: 'on_request' });
    await client.departures.cancel({ id: departure.id, reason: 'Synthetic test' });
    await client.tours.setStatus({ id: tour.id, status: 'draft' });
    expect((await call(key, 'POST', '/enquiries', request(tour.id))).status).toBe(404);

    expect((await client.enquiries.list({})).items).toEqual([]);
    expect((await rival.client.enquiries.list({})).items).toEqual([]);
  });
});
