import { describe, expect, it } from 'vite-plus/test';
import { addCustomer } from '#/test/fake-core.ts';
import { coreInvoices } from '#/test/fake-payments.ts';
import { setPortalOrigins } from '#/test/fake-portals.ts';
import { channelOnPortal, shop, text, tokens, usePortalApi } from './portal.ts';

const { at, plans, call, asTraveller, book } = usePortalApi();

const tokenFor = (
  orgId: string,
  customerId: string,
  portalId: string,
  expiresIn?: string,
  agentId?: string,
) => tokens().customer(orgId, customerId, portalId, expiresIn, agentId);

const traveller = async (orgId: string, firstName: string, portalId: string) => {
  const customer = addCustomer(orgId, {
    firstName,
    lastName: 'Dorj',
    primaryEmail: `${firstName.toLowerCase()}@example.mn`,
    primaryPhone: '99112233',
  });

  return {
    id: customer.id,
    token: await tokenFor(orgId, customer.id, portalId),
    key: await tokens().portal(orgId, portalId),
  };
};

/** A shop, a traveller who booked on its portal while signed in, and that booking. */
const bookedWhileSignedIn = async (depositEach = 0) => {
  const opened = await shop(10);

  await opened.client.settings.update({
    paymentTerms: {
      depositKind: 'per_passenger',
      deposit: depositEach,
      balanceDaysBefore: 0,
      installments: 0,
    },
  });

  const me = await traveller(opened.org, 'Saraa', opened.portalId);
  const made = await book(opened.key, opened.departure.id, 2, me.token);

  expect(made.status).toBe(200);

  return { ...opened, me, id: text(made.body.id), number: text(made.body.number) };
};

const preflight = (origin: string) =>
  fetch(`${at.origin}/customer/bookings`, {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization',
    },
  });

const fromPage = (origin: string, token: string) =>
  fetch(`${at.origin}/customer/bookings`, {
    headers: { origin, authorization: `Bearer ${token}` },
  });

/** The portal API's tours, with only this customer token and no portal token. */
const tours = (token?: string) =>
  fetch(`${at.base}/tours`, token ? { headers: { authorization: `Bearer ${token}` } } : {});

describe("a signed-in traveller's /me routes", () => {
  it('refuses a request without a valid customer token', async () => {
    const { org, portalId, key } = await shop(10);
    const { id } = await traveller(org, 'Nomin', portalId);

    const expired = await tokenFor(org, id, portalId, '-1m');

    const mine = (authorization?: string) =>
      fetch(`${at.base}/me/bookings`, {
        headers: { 'x-portal-token': key, ...(authorization && { authorization }) },
      });

    for (const answer of [
      await mine(),
      await mine('Bearer forged'),
      await mine(`Bearer ${expired}`),
    ]) {
      expect(answer.status).toBe(401);
    }
  });

  it('lists the bookings a traveller made on the website while signed in', async () => {
    const { me, number, departure, org, portalId } = await bookedWhileSignedIn();

    const mine = await asTraveller(me, 'GET', '/me/bookings');

    expect(mine.status).toBe(200);
    expect(Object.values(mine.body)).toEqual([
      expect.objectContaining({ number, departureId: departure.id, customerId: me.id }),
    ]);

    const shown = await asTraveller(me, 'GET', `/me/bookings/${number.toLowerCase()}`);

    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ number, customerName: 'Saraa Dorj' });

    const profile = await asTraveller(me, 'GET', '/me');

    expect(profile.body).toMatchObject({
      customerId: me.id,
      firstName: 'Saraa',
      email: 'saraa@example.mn',
    });
    expect(
      await asTraveller(await traveller(org, 'Tuul', portalId), 'GET', '/me/bookings'),
    ).toEqual({
      status: 200,
      body: {},
    });
  });

  it("never shows a traveller another traveller's booking, in the same or another organisation", async () => {
    const { org, me, number, portalId } = await bookedWhileSignedIn();
    const other = await traveller(org, 'Tuul', portalId);
    const elsewhere = await shop(10);

    const sameIdElsewhere = {
      key: elsewhere.key,
      token: await tokenFor(elsewhere.org, me.id, elsewhere.portalId),
    };

    expect((await asTraveller(other, 'GET', `/me/bookings/${number}`)).status).toBe(404);
    expect((await asTraveller(other, 'POST', `/me/bookings/${number}/payments`, {})).status).toBe(
      404,
    );
    expect(await asTraveller(sameIdElsewhere, 'GET', '/me/bookings')).toEqual({
      status: 200,
      body: {},
    });
    expect((await asTraveller(sameIdElsewhere, 'GET', `/me/bookings/${number}`)).status).toBe(404);
  });

  it("shows a traveller their booking without the office's notes, the seller's commission or passengers' documents", async () => {
    const { me, number, channel } = await bookedWhileSignedIn();

    const shown = await asTraveller(me, 'GET', `/me/bookings/${number}`);
    const listed = await asTraveller(me, 'GET', '/me/bookings');
    const said = JSON.stringify([shown.body, listed.body]);

    expect(shown.body.passengers).toEqual([
      expect.objectContaining({ firstName: 'Guest 0' }),
      expect.objectContaining({ firstName: 'Guest 1' }),
    ]);
    expect(shown.body.price).toMatchObject({ total: shown.body.totalAmount });

    for (const hidden of [
      'PASS-0',
      '1990-01-01',
      'From the website',
      'createdBy',
      'commission',
      channel.id,
    ]) {
      expect(said).not.toContain(hidden);
    }
  });

  it('never lets a portal token put a booking in a traveller account it has no token for', async () => {
    const { key, departure, org, portalId } = await shop(10);
    const victim = await traveller(org, 'Tuul', portalId);
    const mine = await traveller(org, 'Saraa', portalId);

    const made = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      customerId: victim.id,
      passengers: [{ firstName: 'Bold' }],
    });

    const signedIn = await book(key, departure.id, 1, mine.token);

    await call(key, 'PATCH', `/bookings/${text(signedIn.body.id)}`, { customerId: victim.id });

    expect(made.status).toBe(200);
    expect(made.body.customerId).not.toBe(victim.id);
    expect(Object.values((await asTraveller(victim, 'GET', '/me/bookings')).body)).toEqual([]);
    expect(Object.values((await asTraveller(mine, 'GET', '/me/bookings')).body)).toHaveLength(1);
  });

  it('lets a traveller pay the deposit of their booking once however often they ask', async () => {
    const { org, me, id, number } = await bookedWhileSignedIn(150_000);

    const pay = () =>
      asTraveller(me, 'POST', `/me/bookings/${number}/payments`, { part: 'deposit' });

    const first = await pay();

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ amount: 300_000, status: 'pending' });
    expect((await pay()).body.id).toBe(first.body.id);
    expect(coreInvoices(org).filter((invoice) => invoice.referenceId === id)).toHaveLength(1);

    const shown = await asTraveller(me, 'GET', `/me/bookings/${number}`);

    expect(shown.body.payments).toEqual([expect.objectContaining({ id: first.body.id })]);
  });

  it('lets a traveller read but not pay while Tours is read-only, and nothing while it is off', async () => {
    const { org, me, number } = await bookedWhileSignedIn();

    plans.set(org, { tier: 'pro', access: 'read_only', saas: false, bundles: [] });

    expect((await asTraveller(me, 'GET', `/me/bookings/${number}`)).status).toBe(200);
    expect((await asTraveller(me, 'POST', `/me/bookings/${number}/payments`, {})).status).toBe(403);

    plans.set(org, { tier: 'pro', access: 'off', saas: false, bundles: [] });

    expect((await asTraveller(me, 'GET', '/me/bookings')).status).toBe(403);
  });

  it("keeps /customer while apps move, giving data to browsers only on the channel's own web addresses", async () => {
    const { org, portalId, me } = await bookedWhileSignedIn();

    setPortalOrigins(org, portalId, ['https://acme.tours.example.com']);

    const own = await fromPage('https://acme.tours.example.com', me.token);
    const stranger = await fromPage('https://evil.example.com', me.token);
    const asked = await preflight('https://evil.example.com');

    expect(own.status).toBe(200);
    expect(own.headers.get('access-control-allow-origin')).toBe('https://acme.tours.example.com');
    expect(stranger.status).toBe(403);
    expect(asked.status).toBe(204);
    expect((await fromPage('https://acme.tours.example.com', me.token)).status).toBe(200);
    expect(
      (
        await fetch(`${at.origin}/customer/me`, {
          headers: { authorization: `Bearer ${me.token}` },
        })
      ).status,
    ).toBe(200);
  });

  it('shows a traveller only the bookings of the channel they signed in to', async () => {
    const { org, client, departure, me, number } = await bookedWhileSignedIn();
    const other = await channelOnPortal(org, client, 'Partner site');

    await client.listings.save({ channelId: other.channel.id, tourId: departure.tourId });

    const there = { key: other.key, token: await tokenFor(org, me.id, other.portalId) };

    expect(await asTraveller(there, 'GET', '/me/bookings')).toEqual({ status: 200, body: {} });
    expect((await asTraveller(there, 'GET', `/me/bookings/${number}`)).status).toBe(404);
    expect((await book(other.key, departure.id, 1, there.token)).status).toBe(200);
    expect(Object.values((await asTraveller(there, 'GET', '/me/bookings')).body)).toHaveLength(1);
    expect(Object.values((await asTraveller(me, 'GET', '/me/bookings')).body)).toHaveLength(1);
  });

  it("refuses a portal that isn't a Tours channel's, and a switched-off channel", async () => {
    const { org, client, channel, me } = await bookedWhileSignedIn();

    const strangers = {
      key: await tokens().portal(org, 'another-plugins-portal'),
      token: await tokenFor(org, me.id, 'another-plugins-portal'),
    };

    expect((await asTraveller(strangers, 'GET', '/me/bookings')).status).toBe(401);

    await client.channels.update({ id: channel.id, active: false });

    expect((await asTraveller(me, 'GET', '/me')).status).toBe(401);
    // At the old address the traveller's token alone still finds the channel, which is off.
    expect(
      (
        await fetch(`${at.origin}/customer/me`, {
          headers: { authorization: `Bearer ${me.token}` },
        })
      ).status,
    ).toBe(403);
  });
});

describe('website API with a customer token', () => {
  it("refuses a token from another organisation or channel, or one that isn't valid", async () => {
    const { org, client, key, departure } = await shop(10);
    const elsewhere = await shop(10);
    const fromThere = await traveller(elsewhere.org, 'Tuul', elsewhere.portalId);
    const partner = await channelOnPortal(org, client, 'Partner site');
    const onPartner = await traveller(org, 'Bold', partner.portalId);

    expect((await book(key, departure.id, 1, fromThere.token)).status).toBe(401);
    expect((await book(key, departure.id, 1, onPartner.token)).status).toBe(401);
    expect((await call(key, 'GET', '/tours', undefined, 'forged')).status).toBe(401);
    expect((await call(key, 'GET', '/tours')).status).toBe(200);
  });

  it("lets core's agent read with only a traveller's token while their channel is on", async () => {
    const { org, client, channel, tour, portalId } = await shop(10);
    const me = await traveller(org, 'Saraa', portalId);
    const agent = await tokenFor(org, me.id, portalId, '15m', 'agent-1');
    const nowhere = await tokenFor(org, me.id, 'no-such-portal', '15m', 'agent-1');

    const read = await tours(agent);

    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ items: [{ id: tour.id }] });
    // A traveller's own token needs the portal's.
    expect((await tours(me.token)).status).toBe(401);
    expect((await tours(nowhere)).status).toBe(401);
    expect((await tours('forged')).status).toBe(401);
    expect((await tours()).status).toBe(401);

    await client.channels.update({ id: channel.id, active: false });

    expect((await tours(agent)).status).toBe(401);
  });

  it('books for the signed-in traveller even when the portal names someone else', async () => {
    const { org, key, departure, portalId } = await shop(10);
    const me = await traveller(org, 'Saraa', portalId);
    const someoneElse = await traveller(org, 'Tuul', portalId);

    const made = await call(
      key,
      'POST',
      '/bookings',
      {
        departureId: departure.id,
        customerId: someoneElse.id,
        passengers: [{ firstName: 'Saraa' }],
      },
      me.token,
    );

    expect(made.body).toMatchObject({ customerId: me.id });
    expect(Object.values((await asTraveller(someoneElse, 'GET', '/me/bookings')).body)).toEqual([]);
  });
});
