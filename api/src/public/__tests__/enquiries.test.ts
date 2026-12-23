import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { LIMITS } from '#/public/http.ts';
import { coreInvoices } from '#/test/fake-payments.ts';
import { auditOf, clientAs, eventsOf } from '#/test/helpers.ts';
import { channelOnPortal, shop, tokens, usePortalApi } from './portal.ts';

const { at, call, plans } = usePortalApi();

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

const enquiryFrom = (key: string, ip: string, body: unknown, prefix = at.base) =>
  fetch(`${prefix}/enquiries`, {
    method: 'POST',
    headers: {
      'x-portal-token': key,
      'x-visitor-ip': ip,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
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
    expect(coreInvoices(org)).toEqual([]);

    const quotation = await client.quotations.create({ enquiryId: id });

    expect(quotation).toMatchObject({ status: 'draft', enquiryId: id, adults: 3 });
    expect(quotation.days).toHaveLength(3);
    await expect(staff.quotations.listAll({ channelId: channel.id })).resolves.toMatchObject({
      items: [{ id: quotation.id }],
    });
    const other = await client.channels.create({ name: 'Other', kind: 'agent' });

    await expect(staff.quotations.listAll({ channelId: other.id })).resolves.toMatchObject({
      items: [],
    });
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

  it('shares the visitor allowance across addresses in one IPv6 subnet and both portal routes', async () => {
    const { key, tour } = await withEnquiries();

    for (let i = 1; i <= LIMITS.enquiries; i += 1) {
      const answer = await enquiryFrom(key, `2001:db8:10:20::${i}`, {});

      expect(answer.status).toBe(400);
    }

    const legacy = `${at.origin}/public/v1`;

    expect((await enquiryFrom(key, '2001:db8:10:20::aa', request(tour.id), legacy)).status).toBe(
      429,
    );
    expect((await enquiryFrom(key, '2001:db8:10:21::1', request(tour.id))).status).toBe(200);
  });

  it('caps total intake across visitor addresses and secret keys for one portal', async () => {
    const { org, key, tour, client, portalId } = await withEnquiries();
    const otherPortal = await channelOnPortal(org, client, 'Another website', [...enabled]);
    const otherKey = await tokens().portal(org, portalId, 'extra-secret');

    const answers = await Promise.all(
      Array.from({ length: LIMITS.portalEnquiries }, (_, i) =>
        enquiryFrom(i % 2 === 0 ? key : otherKey, `192.0.2.${i + 1}`, {}),
      ),
    );

    expect(answers.map((answer) => answer.status)).toEqual(Array(LIMITS.portalEnquiries).fill(400));
    expect((await enquiryFrom(otherKey, '198.51.100.1', request(tour.id))).status).toBe(429);
    expect((await enquiryFrom(otherPortal.key, '198.51.100.1', {})).status).toBe(400);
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
