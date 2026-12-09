import { describe, expect, it } from 'vite-plus/test';
import { browserToken, guestOrder, idOf, keyOf, sender, signedIn, sites } from './access.ts';
import { shop, text, tokens, usePortalApi } from './portal.ts';

// A browser or app with the channel's publishable key reaches an existing booking or hold only
// with proof it is theirs (docs/browser-booking-access.md). The company's server keeps its access.

const { at, book, call } = usePortalApi();
const send = sender(() => at.base);

describe('a browser without proof', () => {
  it('gets nothing from a booking id: no reading, changing, confirming, paying or cancelling', async () => {
    const { key, departure, browser } = await sites();
    const id = idOf(await book(key, departure.id));

    const answers = await Promise.all([
      send(browser, 'GET', `/bookings/${id}`),
      send(browser, 'PATCH', `/bookings/${id}`, { body: { contactPhone: '+97699112233' } }),
      send(browser, 'POST', `/bookings/${id}/confirm`),
      send(browser, 'POST', `/bookings/${id}/cancel`, { body: { reason: 'Not mine' } }),
      send(browser, 'POST', `/bookings/${id}/payments`, { body: {} }),
      send(browser, 'POST', `/bookings/${id}/bank-transfer`, { body: {} }),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404, 404]);
    expect((await call(key, 'GET', `/bookings/${id}`)).body.status).toBe('on_hold');
  });

  it('can’t turn a booking number and contact email into the booking, or cancel it', async () => {
    const { key, departure, browser } = await sites();
    const booked = await book(key, departure.id);

    const found = await send(browser, 'POST', '/bookings/find', {
      body: { number: text(booked.body.number), email: 'bat@example.mn' },
    });

    const cancelled = await send(browser, 'POST', `/bookings/${idOf(booked)}/cancel`, {
      body: { reason: 'Found by number' },
    });

    expect([found.status, found.body.id]).toEqual([403, undefined]);
    expect(cancelled.status).toBe(404);
  });

  it('can’t read, release, confirm or book another visitor’s hold', async () => {
    const { org, portalId, departure, browser } = await sites();

    const placed = await send(browser, 'POST', '/capacity-holds', {
      body: { departureId: departure.id, seats: 2 },
    });

    const stranger = await browserToken(org, portalId);
    const hold = idOf(placed);

    const answers = await Promise.all([
      send(stranger, 'GET', `/capacity-holds/${hold}`),
      send(stranger, 'POST', `/capacity-holds/${hold}/release`),
      send(stranger, 'POST', `/capacity-holds/${hold}/confirm`, {
        body: { contactName: 'Someone', passengers: [{ firstName: 'A' }, { firstName: 'B' }] },
      }),
      send(stranger, 'POST', '/bookings', {
        body: { ...guestOrder(departure.id), holdId: hold, passengers: [{ firstName: 'A' }] },
      }),
      // A guessed key opens nothing either.
      send(stranger, 'POST', `/capacity-holds/${hold}/release`, { key: `tgk_${'A'.repeat(43)}` }),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404]);
    expect(
      (await send(browser, 'GET', `/capacity-holds/${hold}`, { key: keyOf(placed) })).body.status,
    ).toBe('active');
  });

  it('as an app without an origin, is held to the same rules', async () => {
    const { org, portalId, key, departure } = await sites();
    const app = await browserToken(org, portalId, null);
    const id = idOf(await book(key, departure.id));

    expect((await send(app, 'GET', `/bookings/${id}`, { origin: null })).status).toBe(404);
  });
});

describe('the company’s server', () => {
  it('still reads, finds, changes and cancels every booking on its channel, with passports', async () => {
    const { key, departure } = await sites();
    const booked = await book(key, departure.id);
    const id = idOf(booked);

    const read = await call(key, 'GET', `/bookings/${id}`);

    const found = await call(key, 'POST', '/bookings/find', {
      number: text(booked.body.number),
      email: 'bat@example.mn',
    });

    const changed = await call(key, 'PATCH', `/bookings/${id}`, { notes: 'Called back' });
    const cancelled = await call(key, 'POST', `/bookings/${id}/cancel`, { reason: 'Asked to' });

    expect(read.body.passengers).toEqual(
      expect.arrayContaining([expect.objectContaining({ documentNumber: 'PASS-0' })]),
    );
    expect(booked.body.accessKey).toBeNull();
    expect([found.status, changed.status, cancelled.body.status]).toEqual([200, 200, 'cancelled']);
  });
});

describe('isolation', () => {
  it('never lets one website, or one company, reach another’s booking, even with its key', async () => {
    const { departure, browser, other } = await sites();
    const elsewhere = await shop();
    const theirs = await browserToken(elsewhere.org, elsewhere.portalId);
    const made = await send(browser, 'POST', '/bookings', { body: guestOrder(departure.id) });
    const path = `/bookings/${idOf(made)}`;

    expect((await send(browser, 'GET', path, { key: keyOf(made) })).status).toBe(200);
    expect((await send(other.browser, 'GET', path, { key: keyOf(made) })).status).toBe(404);
    expect((await call(other.key, 'GET', path)).status).toBe(404);
    expect((await send(theirs, 'GET', path, { key: keyOf(made) })).status).toBe(404);
    expect((await call(elsewhere.key, 'GET', path)).status).toBe(404);
  });

  it('never lets one guest’s key open another guest’s booking', async () => {
    const { departure, browser } = await sites();
    const first = await send(browser, 'POST', '/bookings', { body: guestOrder(departure.id) });
    const second = await send(browser, 'POST', '/bookings', { body: guestOrder(departure.id) });

    expect(
      (await send(browser, 'GET', `/bookings/${idOf(second)}`, { key: keyOf(first) })).status,
    ).toBe(404);
    expect(keyOf(first)).not.toBe(keyOf(second));
  });

  it('never lets a customer token from one website reach a booking made on another', async () => {
    const { org, departure, key, portalId, other } = await sites();
    const traveller = await signedIn(org, portalId);
    const made = await book(key, departure.id, 1, traveller.token);
    const onOther = await tokens().customer(org, traveller.id, other.portalId);

    expect(made.status).toBe(200);
    expect(
      (await call(key, 'GET', `/me/bookings/${text(made.body.number)}`, undefined, traveller.token))
        .status,
    ).toBe(200);
    expect(
      (await send(other.browser, 'GET', `/bookings/${idOf(made)}`, { customer: onOther })).status,
    ).toBe(404);
  });
});
