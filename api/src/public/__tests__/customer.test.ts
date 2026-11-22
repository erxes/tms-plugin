import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { addCustomer } from '#/test/fake-core.ts';
import { coreInvoices } from '#/test/fake-payments.ts';
import { newOrg } from '#/test/helpers.ts';
import { fakeCoreTokens } from '#/test/session.ts';
import { shop, text, useWebsiteApi } from './website.ts';

const { at, plans, call, asTraveller, book } = useWebsiteApi();

let tokenFor: Awaited<ReturnType<typeof fakeCoreTokens>>['customer'];

beforeAll(async () => {
  tokenFor = (await fakeCoreTokens()).customer;
});

const traveller = async (orgId: string, firstName: string) => {
  const customer = addCustomer(orgId, {
    firstName,
    lastName: 'Dorj',
    primaryEmail: `${firstName.toLowerCase()}@example.mn`,
    primaryPhone: '99112233',
  });

  return { id: customer.id, token: await tokenFor(orgId, customer.id) };
};

/** A shop, a traveller who booked on its website while signed in, and that booking. */
const bookedWhileSignedIn = async () => {
  const opened = await shop(10);
  const me = await traveller(opened.org, 'Saraa');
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

describe('customer API', () => {
  it('refuses a request without a valid customer token', async () => {
    const org = newOrg();
    const { id } = await traveller(org, 'Nomin');

    const expired = await tokenFor(org, id, '-1m');

    for (const answer of [
      await fetch(`${at.origin}/customer/bookings`),
      await fetch(`${at.origin}/customer/bookings`, {
        headers: { authorization: 'Bearer forged' },
      }),
      await fetch(`${at.origin}/customer/bookings`, {
        headers: { authorization: `Bearer ${expired}` },
      }),
    ]) {
      expect(answer.status).toBe(401);
    }
  });

  it('lists the bookings a traveller made on the website while signed in', async () => {
    const { me, number, departure, org } = await bookedWhileSignedIn();

    const mine = await asTraveller(me.token, 'GET', '/bookings');

    expect(mine.status).toBe(200);
    expect(Object.values(mine.body)).toEqual([
      expect.objectContaining({ number, departureId: departure.id, customerId: me.id }),
    ]);

    const shown = await asTraveller(me.token, 'GET', `/bookings/${number.toLowerCase()}`);

    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ number, customerName: 'Saraa Dorj' });

    const profile = await asTraveller(me.token, 'GET', '/me');

    expect(profile.body).toMatchObject({
      customerId: me.id,
      firstName: 'Saraa',
      email: 'saraa@example.mn',
    });
    expect(await asTraveller((await traveller(org, 'Tuul')).token, 'GET', '/bookings')).toEqual({
      status: 200,
      body: {},
    });
  });

  it("never shows a traveller another traveller's booking, in the same or another organisation", async () => {
    const { org, me, number } = await bookedWhileSignedIn();
    const other = await traveller(org, 'Tuul');
    const sameIdElsewhere = await tokenFor(newOrg(), me.id);

    expect((await asTraveller(other.token, 'GET', `/bookings/${number}`)).status).toBe(404);
    expect(
      (await asTraveller(other.token, 'POST', `/bookings/${number}/payments`, {})).status,
    ).toBe(404);
    expect(await asTraveller(sameIdElsewhere, 'GET', '/bookings')).toEqual({
      status: 200,
      body: {},
    });
    expect((await asTraveller(sameIdElsewhere, 'GET', `/bookings/${number}`)).status).toBe(404);
  });

  it("shows a traveller their booking without the office's notes, the seller's commission or passengers' documents", async () => {
    const { me, number, channel } = await bookedWhileSignedIn();

    const shown = await asTraveller(me.token, 'GET', `/bookings/${number}`);
    const listed = await asTraveller(me.token, 'GET', '/bookings');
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

  it('never lets a website key put a booking in a traveller account it has no token for', async () => {
    const { key, departure, org } = await shop(10);
    const victim = await traveller(org, 'Tuul');
    const mine = await traveller(org, 'Saraa');

    const made = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      customerId: victim.id,
      passengers: [{ firstName: 'Bold' }],
    });

    const signedIn = await book(key, departure.id, 1, mine.token);

    await call(key, 'PATCH', `/bookings/${text(signedIn.body.id)}`, { customerId: victim.id });

    expect(made.status).toBe(200);
    expect(made.body.customerId).not.toBe(victim.id);
    expect(Object.values((await asTraveller(victim.token, 'GET', '/bookings')).body)).toEqual([]);
    expect(Object.values((await asTraveller(mine.token, 'GET', '/bookings')).body)).toHaveLength(1);
  });

  it('lets a traveller pay the deposit of their booking once however often they ask', async () => {
    const { client, org, me, id, number } = await bookedWhileSignedIn();

    await client.bookings.update({ id, depositAmount: 300_000 });

    const pay = () =>
      asTraveller(me.token, 'POST', `/bookings/${number}/payments`, { part: 'deposit' });

    const first = await pay();

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ amount: 300_000, status: 'pending' });
    expect((await pay()).body.id).toBe(first.body.id);
    expect(coreInvoices(org).filter((invoice) => invoice.referenceId === id)).toHaveLength(1);

    const shown = await asTraveller(me.token, 'GET', `/bookings/${number}`);

    expect(shown.body.payments).toEqual([expect.objectContaining({ id: first.body.id })]);
  });

  it('lets a traveller read but not pay while Tours is read-only, and nothing while it is off', async () => {
    const { org, me, number } = await bookedWhileSignedIn();

    plans.set(org, { tier: 'pro', access: 'read_only', saas: false, bundles: [] });

    expect((await asTraveller(me.token, 'GET', `/bookings/${number}`)).status).toBe(200);
    expect((await asTraveller(me.token, 'POST', `/bookings/${number}/payments`, {})).status).toBe(
      403,
    );

    plans.set(org, { tier: 'pro', access: 'off', saas: false, bundles: [] });

    expect((await asTraveller(me.token, 'GET', '/bookings')).status).toBe(403);
  });

  it("answers browsers only from the operator's own sites", async () => {
    const own = await preflight('https://acme.tours.example.com');
    const stranger = await preflight('https://evil.example.com');

    expect(own.headers.get('access-control-allow-origin')).toBe('https://acme.tours.example.com');
    expect(stranger.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('website API with a customer token', () => {
  it("refuses a token from another organisation, or one that isn't valid", async () => {
    const { key, departure } = await shop(10);
    const elsewhere = await traveller(newOrg(), 'Tuul');

    expect((await book(key, departure.id, 1, elsewhere.token)).status).toBe(401);
    expect((await call(key, 'GET', '/tours', undefined, 'forged')).status).toBe(401);
    expect((await call(key, 'GET', '/tours')).status).toBe(200);
  });

  it('books for the signed-in traveller even when the website names someone else', async () => {
    const { org, key, departure } = await shop(10);
    const me = await traveller(org, 'Saraa');
    const someoneElse = await traveller(org, 'Tuul');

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
    expect(Object.values((await asTraveller(someoneElse.token, 'GET', '/bookings')).body)).toEqual(
      [],
    );
  });
});
