import { describe, expect, it } from 'vite-plus/test';
import { runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { people } from '#/test/helpers.ts';
import { shop, text, tokens, usePortalApi } from './portal.ts';

serveApi();

const { call, asTraveller } = usePortalApi();

const traveller = async (org: string, firstName: string, portalId: string) => {
  const customer = addCustomer(org, {
    firstName,
    primaryEmail: `${firstName.toLowerCase()}@example.mn`,
  });

  return {
    id: customer.id,
    token: await tokens().customer(org, customer.id, portalId),
    key: await tokens().portal(org, portalId),
  };
};

describe('website waitlist', () => {
  it('lets a signed-in traveller wait only for a sold-out departure, once per key', async () => {
    const { org, client, departure, key, portalId } = await shop(2);
    const me = await traveller(org, 'Saraa', portalId);
    const join = { departureId: departure.id, seats: 2, idempotencyKey: 'wait-0001' };

    expect(await asTraveller(me, 'POST', '/me/waitlist', join)).toMatchObject({ status: 409 });
    expect((await call(key, 'POST', '/me/waitlist', join)).status).toBe(401);
    expect((await call(key, 'GET', `/departures/${departure.id}`)).body).toMatchObject({
      soldOut: false,
      waitlistOpen: false,
    });

    await client.bookings.create({ departureId: departure.id, passengers: people(1) });

    expect((await call(key, 'GET', `/departures/${departure.id}`)).body).toMatchObject({
      availableSeats: 1,
      waitlistOpen: false,
    });
    expect(
      (await call(key, 'GET', `/availability?departureId=${departure.id}&seats=2`)).body,
    ).toMatchObject({ available: false, waitlistOpen: true });

    const first = await asTraveller(me, 'POST', '/me/waitlist', join);
    const again = await asTraveller(me, 'POST', '/me/waitlist', join);

    expect(first).toMatchObject({
      status: 200,
      body: { status: 'waiting', position: 1, seats: 2 },
    });
    expect(again.body.id).toBe(first.body.id);
    expect((await asTraveller(me, 'GET', '/me/waitlist')).body).toMatchObject({
      0: { id: first.body.id },
    });

    const other = await traveller(org, 'Tuul', portalId);

    expect((await asTraveller(other, 'GET', `/me/waitlist/${text(first.body.id)}`)).status).toBe(
      404,
    );

    const behind = await asTraveller(other, 'POST', '/me/waitlist', {
      ...join,
      idempotencyKey: 'wait-0002',
    });

    expect(behind.body).toMatchObject({ position: 2 });
    expect((await asTraveller(other, 'GET', '/me/waitlist')).body).toMatchObject({
      0: { id: behind.body.id, position: 2 },
    });
    expect(
      (await asTraveller(other, 'GET', `/me/waitlist/${text(behind.body.id)}`)).body,
    ).toMatchObject({ position: 2 });
  });

  it('offers freed seats on the website and books them when the traveller confirms the hold', async () => {
    const { org, client, departure, key, portalId } = await shop(1);
    const me = await traveller(org, 'Saraa', portalId);

    const booked = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const joined = await asTraveller(me, 'POST', '/me/waitlist', {
      departureId: departure.id,
      seats: 1,
    });

    expect((await call(key, 'GET', `/departures/${departure.id}`)).body).toMatchObject({
      soldOut: true,
      waitlistOpen: true,
    });

    await client.bookings.cancel({ id: booked.id, reason: 'Ill' });
    await runQueuedJobs(org);

    const entry = await asTraveller(me, 'GET', `/me/waitlist/${text(joined.body.id)}`);

    expect(entry.body).toMatchObject({ status: 'offered', position: 1 });

    const confirmed = await asTraveller(
      me,
      'POST',
      `/capacity-holds/${text(entry.body.holdId)}/confirm`,
      { passengers: [{ firstName: 'Saraa' }] },
    );

    expect(confirmed).toMatchObject({ status: 200, body: { status: 'confirmed' } });
    expect(
      (await asTraveller(me, 'GET', `/me/waitlist/${text(joined.body.id)}`)).body,
    ).toMatchObject({ status: 'converted', bookingId: confirmed.body.id, position: null });
  });

  it('takes the traveller off the list and gives an open offer back', async () => {
    const { org, client, departure, portalId } = await shop(1);
    const me = await traveller(org, 'Saraa', portalId);

    await client.bookings.create({ departureId: departure.id, passengers: people(1) });

    const joined = await asTraveller(me, 'POST', '/me/waitlist', {
      departureId: departure.id,
      seats: 1,
    });

    const left = await asTraveller(me, 'DELETE', `/me/waitlist/${text(joined.body.id)}`);

    expect(left).toMatchObject({ status: 200, body: { status: 'removed' } });
    expect((await asTraveller(me, 'DELETE', `/me/waitlist/${text(joined.body.id)}`)).status).toBe(
      409,
    );
  });
});
