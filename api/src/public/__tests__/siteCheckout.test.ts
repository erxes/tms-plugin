import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { coreInvoices, payInvoice, returnUrlOf } from '#/test/fake-payments.ts';
import { setPortalOrigins } from '#/test/fake-portals.ts';
import { idOf, keyOf, sites } from './access.ts';
import { type Answer, channelOnPortal, shop, usePortalApi } from './portal.ts';

// The company's website server books for its visitor as the visitor's guest (`X-Act-As: guest`):
// TMS gives it the guest's key and keeps the guest's rules, so the site never opens a booking its
// visitor holds no key to (docs/site.md, docs/browser-booking-access.md).

const { at, call } = usePortalApi();

const SITE = 'https://tours.example.mn';

/** A call from the website's server, with its secret key's token, acting as its visitor. */
const asGuest = async (
  token: string,
  method: string,
  path: string,
  { body, key, acting = 'guest' }: { body?: unknown; key?: string; acting?: string } = {},
): Promise<Answer> => {
  const response = await fetch(`${at.base}${path}`, {
    method,
    headers: {
      'x-portal-token': token,
      'x-act-as': acting,
      'x-visitor-ip': '203.0.113.7',
      'content-type': 'application/json',
      ...(key && { 'x-booking-key': key }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const parsed: unknown = await response.json().catch(() => ({}));

  return {
    status: response.status,
    body: typeof parsed === 'object' && parsed !== null ? { ...parsed } : {},
  };
};

const order = (passengers = 1, idempotencyKey = randomUUID()) => ({
  contactName: 'Bat Dorj',
  contactEmail: `${randomUUID()}@example.mn`,
  contactPhone: '+97699001122',
  passengers: Array.from({ length: passengers }, (_, n) => ({
    firstName: `Traveller ${n}`,
    lastName: 'Dorj',
    documentNumber: `PASS-${n}`,
  })),
  idempotencyKey,
});

/** A website's checkout: seats held for its visitor, then booked with the hold's key. */
const checkout = async (seats = 1) => {
  const site = await sites();

  const hold = await asGuest(site.key, 'POST', '/capacity-holds', {
    body: { departureId: site.departure.id, seats, idempotencyKey: randomUUID() },
  });

  const details = order(seats);

  const book = (idempotencyKey = details.idempotencyKey) =>
    asGuest(site.key, 'POST', `/capacity-holds/${idOf(hold)}/confirm`, {
      body: { ...details, idempotencyKey },
      key: keyOf(hold),
    });

  return { ...site, hold, book };
};

const bookingsOn = (org: string, departureId: string) =>
  withOrg(org, (tx) =>
    tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.departureId, departureId)),
  );

describe('a website server acting as its guest', () => {
  it('gets the guest’s key with the hold, and the booking opens only with it', async () => {
    const { key, hold, book } = await checkout();

    expect(hold.status).toBe(200);
    expect(keyOf(hold)).toMatch(/^tgk_[\w-]{43}$/);

    const made = await book();
    const id = idOf(made);

    expect(made.body).toMatchObject({ status: 'confirmed' });

    const without = await asGuest(key, 'GET', `/bookings/${id}`);
    const withKey = await asGuest(key, 'GET', `/bookings/${id}`, { key: keyOf(made) });

    expect(without.status).toBe(404);
    expect(withKey.status).toBe(200);
    // The guest's view: passports stay hidden, even to the site that sent them.
    expect(JSON.stringify(withKey.body)).not.toContain('PASS-0');
    // The same server without the header is still trusted with every booking on its channel.
    expect((await call(key, 'GET', `/bookings/${id}`)).status).toBe(200);
  });

  it('refuses another visitor’s key, a made-up one, a revoked one, another website’s and another company’s', async () => {
    const { org, client, key, departure, other, book } = await checkout();
    const made = await book();
    const id = idOf(made);

    const stranger = await asGuest(key, 'POST', '/capacity-holds', {
      body: { departureId: departure.id, seats: 1, idempotencyKey: randomUUID() },
    });

    const elsewhere = await shop(5);

    const answers = await Promise.all([
      asGuest(key, 'GET', `/bookings/${id}`, { key: keyOf(stranger) }),
      asGuest(key, 'GET', `/bookings/${id}`, { key: `tgk_${'A'.repeat(43)}` }),
      asGuest(other.key, 'GET', `/bookings/${id}`, { key: keyOf(made) }),
      asGuest(elsewhere.key, 'GET', `/bookings/${id}`, { key: keyOf(made) }),
      asGuest(key, 'POST', `/bookings/${id}/payments`, { body: {}, key: keyOf(stranger) }),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404]);

    await client.bookings.revokeGuestKey({ id });

    const revoked = await asGuest(key, 'GET', `/bookings/${id}`, { key: keyOf(made) });

    expect(revoked.status).toBe(404);
    expect(org).not.toBe(elsewhere.org);
  });

  it('answers a retried or double-pressed booking with the one booking and its key', async () => {
    const { org, departure, book } = await checkout(2);
    const idempotencyKey = randomUUID();

    const [first, second] = await Promise.all([book(idempotencyKey), book(idempotencyKey)]);
    const later = await book(idempotencyKey);

    expect([first.status, second.status, later.status]).toEqual([200, 200, 200]);
    expect(new Set([idOf(first), idOf(second), idOf(later)]).size).toBe(1);
    expect(keyOf(later)).toBe(keyOf(first));
    expect(await bookingsOn(org, departure.id)).toHaveLength(1);
  });
});

describe('a website’s guest holding seats', () => {
  it('never sells more seats than the departure has when visitors hold at once', async () => {
    const { key, departure } = await shop(3);

    const tries = await Promise.all(
      Array.from({ length: 6 }, () =>
        asGuest(key, 'POST', '/capacity-holds', {
          body: { departureId: departure.id, seats: 1, idempotencyKey: randomUUID() },
        }),
      ),
    );

    expect(tries.filter((answer) => answer.status === 200)).toHaveLength(3);
    expect(tries.filter((answer) => answer.status === 409)).toHaveLength(3);

    const left = await call(key, 'GET', `/availability?departureId=${departure.id}&seats=1`);

    expect(left.body).toMatchObject({ availableSeats: 0, available: false });
  });

  it('gives an expired hold’s seats back and books nothing on it', async () => {
    const { org, key, departure, hold, book } = await checkout(2);

    await withOrg(org, (tx) =>
      tx
        .update(holds)
        .set({ expiresAt: sql`now() - interval '1 minute'` })
        .where(eq(holds.id, idOf(hold))),
    );

    const late = await book();
    const read = await asGuest(key, 'GET', `/capacity-holds/${idOf(hold)}`, { key: keyOf(hold) });
    const left = await call(key, 'GET', `/availability?departureId=${departure.id}&seats=10`);

    expect(late.status).toBe(409);
    expect(read.body).toMatchObject({ live: false });
    expect(left.body).toMatchObject({ availableSeats: 10 });
    expect(await bookingsOn(org, departure.id)).toHaveLength(0);
  });

  it('refuses an X-Act-As it doesn’t know', async () => {
    const { key } = await shop();

    const answer = await asGuest(key, 'GET', '/site', { acting: 'office' });

    expect(answer.status).toBe(400);
  });
});

/** A guest's booking on a website whose portal answers at SITE, and its payment calls. */
const paid = async () => {
  const site = await checkout();

  setPortalOrigins(site.org, site.portalId, [SITE]);

  const made = await site.book();

  const pay = (body: Record<string, unknown>) =>
    asGuest(site.key, 'POST', `/bookings/${idOf(made)}/payments`, { body, key: keyOf(made) });

  const refresh = (key = keyOf(made)) =>
    asGuest(site.key, 'POST', `/bookings/${idOf(made)}/payments/refresh`, { key });

  const invoiceOf = () =>
    coreInvoices(site.org).find((invoice) => invoice.referenceId === idOf(made))?.id ?? '';

  return { ...site, made, pay, refresh, invoiceOf };
};

describe('a website’s guest paying', () => {
  it('sends the payer back only to a page on the portal’s own web addresses', async () => {
    const { pay, invoiceOf } = await paid();

    const away = await pay({ returnUrl: 'https://evil.example/mn/bookings' });
    const home = await pay({ returnUrl: `${SITE}/mn/bookings/return` });

    expect(away.status).toBe(400);
    expect(home.status).toBe(200);
    expect(returnUrlOf(invoiceOf())).toBe(`${SITE}/mn/bookings/return`);
  });

  it('shows the booking paid only once core says its invoice is paid', async () => {
    const { org, made, pay, refresh, invoiceOf } = await paid();

    await pay({});

    const before = await refresh();

    expect(before.body).toMatchObject({ paidAmount: 0 });
    expect(before.body.payments).toEqual([expect.objectContaining({ status: 'pending' })]);

    payInvoice(org, invoiceOf());

    const after = await refresh();

    expect(after.body).toMatchObject({ paidAmount: Number(made.body.totalAmount) });
    expect(after.body.payments).toEqual([expect.objectContaining({ status: 'paid' })]);
    expect((await refresh(`tgk_${'B'.repeat(43)}`)).status).toBe(404);
    expect(coreInvoices(org).filter((row) => row.status === 'paid')).toHaveLength(1);
  });
});

describe('the site settings a checkout reads', () => {
  it('says whether the channel books online, and how it holds seats and what it asks', async () => {
    const { org, client, key } = await shop();
    const browsing = await channelOnPortal(org, client, 'Brochure', ['catalog:read']);

    await client.settings.update({
      holdMinutes: 20,
      infantsTakeSeats: false,
      confirmNeedsDetails: ['lastName', 'documentNumber'],
    });

    const [own, brochure] = await Promise.all([
      call(key, 'GET', '/site'),
      call(browsing.key, 'GET', '/site'),
    ]);

    expect(own.body).toMatchObject({
      booksOnline: true,
      holdMinutes: 20,
      infantsTakeSeats: false,
      travellerDetails: ['lastName', 'documentNumber'],
    });
    expect(brochure.body).toMatchObject({ booksOnline: false });
  });
});
