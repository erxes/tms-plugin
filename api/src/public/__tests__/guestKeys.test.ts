import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { departures } from '#/db/schema/catalog.ts';
import { auditEntriesOf, clientAs } from '#/test/helpers.ts';
import { guestOrder, idOf, keyOf, sender, signedIn, sites } from './access.ts';
import { text, tokens, usePortalApi } from './portal.ts';

// A guest's key to their hold and booking, the traveller who owns a booking online, and the claim
// that joins the two (docs/browser-booking-access.md).

const { at, call } = usePortalApi();
const send = sender(() => at.base);

const guestBooking = async (email?: string) => {
  const site = await sites();
  const order = guestOrder(site.departure.id, email);

  const made = await send(site.browser, 'POST', '/bookings', { body: order });

  return { ...site, order, made, id: idOf(made), key: keyOf(made), serverKey: site.key };
};

describe('a guest key', () => {
  it('comes with a guest’s booking, unguessable, and opens only the guest’s view of it', async () => {
    const { browser, made, id, key } = await guestBooking();

    const read = await send(browser, 'GET', `/bookings/${id}`, { key });

    expect(key).toMatch(/^tgk_[\w-]{43}$/);
    expect(key).not.toContain(id);
    expect(read.status).toBe(200);
    expect(read.body.passengers).toEqual([
      expect.objectContaining({
        firstName: 'Saraa',
        documentNumber: '',
        birthDate: null,
        personalHidden: true,
      }),
    ]);
    expect(made.body.number).toEqual(read.body.number);
  });

  it('lets its guest confirm and pay, and leaves changing and cancelling to the company', async () => {
    const { browser, id, key } = await guestBooking();

    const confirmed = await send(browser, 'POST', `/bookings/${id}/confirm`, { key });

    const transfer = await send(browser, 'POST', `/bookings/${id}/bank-transfer`, {
      key,
      body: {},
    });

    const changed = await send(browser, 'PATCH', `/bookings/${id}`, {
      key,
      body: { contactPhone: '+97688000000' },
    });

    const cancelled = await send(browser, 'POST', `/bookings/${id}/cancel`, {
      key,
      body: { reason: 'Changed my mind' },
    });

    expect(confirmed.body.status).toBe('confirmed');
    // The channel offers no bank transfer: the key got past the access check to the rule.
    expect(transfer.status).toBe(400);
    expect([changed.status, cancelled.status]).toEqual([403, 403]);
  });

  it('answers the same key to a retried or simultaneous create, and refuses a short retry key', async () => {
    const { departure, browser } = await sites();
    const order = guestOrder(departure.id);

    const [first, second] = await Promise.all([
      send(browser, 'POST', '/bookings', { body: order }),
      send(browser, 'POST', '/bookings', { body: order }),
    ]);

    const third = await send(browser, 'POST', '/bookings', { body: order });

    const weak = await send(browser, 'POST', '/bookings', {
      body: { ...guestOrder(departure.id), idempotencyKey: 'short-key-1' },
    });

    expect(idOf(second)).toBe(idOf(first));
    expect([keyOf(second), keyOf(third)]).toEqual([keyOf(first), keyOf(first)]);
    expect(weak.status).toBe(400);
  });

  it('follows a hold into the booking it becomes', async () => {
    const { departure, browser } = await sites();

    const hold = await send(browser, 'POST', '/capacity-holds', {
      body: { departureId: departure.id, seats: 1, idempotencyKey: randomUUID() },
    });

    const key = keyOf(hold);

    const booked = await send(browser, 'POST', `/capacity-holds/${idOf(hold)}/confirm`, {
      key,
      body: { contactName: 'Guest', passengers: [{ firstName: 'Saraa' }] },
    });

    const again = await send(browser, 'POST', `/capacity-holds/${idOf(hold)}/confirm`, {
      key,
      body: { contactName: 'Guest', passengers: [{ firstName: 'Saraa' }] },
    });

    expect(keyOf(booked)).toBe(key);
    expect(idOf(again)).toBe(idOf(booked));
    expect((await send(browser, 'GET', `/bookings/${idOf(booked)}`, { key })).status).toBe(200);
  });

  it('stops when the office revokes it, and isn’t given again by a retry', async () => {
    const { client, browser, id, key, order, org, portalId } = await guestBooking();
    const readOnly = clientAs(org, [PERMISSIONS.bookingView]);
    const foreign = await sites();

    await expect(readOnly.bookings.guestAccess({ id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(readOnly.bookings.revokeGuestKey({ id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(foreign.client.bookings.guestAccess({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(foreign.client.bookings.revokeGuestKey({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const access = await client.bookings.guestAccess({ id });

    expect(access).toMatchObject({ state: 'active', portalId });
    expect(typeof access.keyId).toBe('string');
    expect((await send(browser, 'GET', `/bookings/${id}`, { key })).status).toBe(200);
    expect(await auditEntriesOf(org, 'tms.booking.guest_key_revoked')).toEqual([]);
    expect(await client.bookings.revokeGuestKey({ id, expectedKeyId: access.keyId ?? '' })).toEqual(
      {
        revoked: true,
      },
    );
    expect(await client.bookings.revokeGuestKey({ id })).toEqual({ revoked: false });
    expect(await client.bookings.guestAccess({ id })).toEqual({
      state: 'revoked',
      portalId,
      keyId: null,
    });
    expect((await send(browser, 'GET', `/bookings/${id}`, { key })).status).toBe(404);
    expect(await auditEntriesOf(org, 'tms.booking.guest_key_revoked')).toEqual([
      expect.objectContaining({
        actor_user_id: `user-${org}`,
        target_type: 'booking',
        target_id: id,
      }),
    ]);

    const retried = await send(browser, 'POST', '/bookings', { body: order });

    expect(retried.status).toBe(200);
    expect(idOf(retried)).toBe(id);
    expect(retried.body.accessKey).toBeNull();
  });

  it('stops 30 days after the trip ends', async () => {
    const { org, client, browser, id, key, departure } = await guestBooking();
    const read = () => send(browser, 'GET', `/bookings/${id}`, { key });

    const ended = (days: number) =>
      withOrg(org, (tx) =>
        tx
          .update(departures)
          .set({
            startDate: new Date(Date.now() - (days + 2) * 86_400_000).toISOString().slice(0, 10),
            endDate: new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10),
          })
          .where(eq(departures.id, departure.id)),
      );

    await ended(29);
    expect((await read()).status).toBe(200);
    await ended(31);
    expect((await read()).status).toBe(404);
    expect(await client.bookings.guestAccess({ id })).toMatchObject({ state: 'expired' });
  });
});

describe('a traveller’s bookings online', () => {
  it('never shows a guest booking because its contact email is the account’s', async () => {
    const { org, client, serverKey, portalId, made } = await guestBooking('owner@example.mn');
    const { customerId } = await client.bookings.get({ id: idOf(made) });
    const owner = await tokens().customer(org, text(customerId), portalId);

    const listed = await call(serverKey, 'GET', '/me/bookings', undefined, owner);

    const one = await call(
      serverKey,
      'GET',
      `/me/bookings/${text(made.body.number)}`,
      undefined,
      owner,
    );

    expect(listed.status).toBe(200);
    expect(JSON.stringify(listed.body)).not.toContain(text(made.body.number));
    expect(one.status).toBe(404);
  });

  it('owns what it booked signed in: no guest key, its own view, the company cancels', async () => {
    const { org, portalId, browser, departure } = await sites();
    const { token: customer } = await signedIn(org, portalId);

    const made = await send(browser, 'POST', '/bookings', {
      customer,
      body: guestOrder(departure.id),
    });

    const id = idOf(made);

    expect(made.body.accessKey).toBeNull();
    expect((await send(browser, 'GET', `/bookings/${id}`, { customer })).status).toBe(200);
    expect(
      (await send(browser, 'POST', `/bookings/${id}/cancel`, { customer, body: { reason: 'No' } }))
        .status,
    ).toBe(403);
    expect(
      JSON.stringify((await send(browser, 'GET', '/me/bookings', { customer })).body),
    ).toContain(text(made.body.number));
  });

  it('takes a guest booking in with its key; the key then stops, and nobody else can claim it', async () => {
    const { org, portalId, browser, id, key, made } = await guestBooking();
    const { token: traveller } = await signedIn(org, portalId);
    const { token: someone } = await signedIn(org, portalId, 'Someone');

    const claimed = await send(browser, 'POST', '/me/bookings/claim', { customer: traveller, key });
    const listed = await send(browser, 'GET', '/me/bookings', { customer: traveller });

    expect([claimed.status, claimed.body.number]).toEqual([200, made.body.number]);
    expect(JSON.stringify(listed.body)).toContain(text(made.body.number));
    expect((await send(browser, 'GET', `/bookings/${id}`, { key })).status).toBe(404);
    expect((await send(browser, 'GET', `/bookings/${id}`, { customer: traveller })).status).toBe(
      200,
    );
    expect(
      (await send(browser, 'POST', '/me/bookings/claim', { customer: someone, key })).status,
    ).toBe(404);
  });

  it('claims nothing without a key, with a guessed one, or on another website', async () => {
    const { org, browser, key, other } = await guestBooking();
    const { token: onOther } = await signedIn(org, other.portalId);

    const answers = await Promise.all([
      send(other.browser, 'POST', '/me/bookings/claim', { customer: onOther, key }),
      send(browser, 'POST', '/me/bookings/claim', { key }),
      send(other.browser, 'POST', '/me/bookings/claim', { customer: onOther }),
      send(other.browser, 'POST', '/me/bookings/claim', {
        customer: onOther,
        key: `tgk_${'B'.repeat(43)}`,
      }),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([404, 401, 404, 404]);
  });
});

const claimsOf = (org: string) => auditEntriesOf(org, 'tms.booking.claimed');

describe('a claim’s audit entry', () => {
  it('records who took the booking in, through which website, and never the key or a token', async () => {
    const { org, portalId, channel, browser, id, key, made } = await guestBooking();
    const traveller = await signedIn(org, portalId);
    const before = Date.now();

    const claimed = await send(browser, 'POST', '/me/bookings/claim', {
      customer: traveller.token,
      key,
    });

    const [entry, ...more] = await claimsOf(org);

    expect(claimed.status).toBe(200);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      actor_user_id: null,
      target_type: 'booking',
      target_id: id,
      target_label: made.body.number,
      changes: { ownerCustomerId: [null, traveller.id] },
      metadata: { customerId: traveller.id, portalId, channelId: channel.id },
    });
    expect(new Date(entry?.created_at ?? 0).getTime()).toBeGreaterThanOrEqual(before - 1000);

    const written = JSON.stringify(entry);

    expect(written).not.toContain(key);
    expect(written).not.toContain(traveller.token);
    expect(written).not.toContain('Saraa');
    expect(written).not.toContain('PASS-1');
  });

  it('is written once for a retried or simultaneous claim', async () => {
    const { org, portalId, browser, key } = await guestBooking();
    const { token } = await signedIn(org, portalId);
    const claim = () => send(browser, 'POST', '/me/bookings/claim', { customer: token, key });

    const together = await Promise.all([claim(), claim()]);
    const retried = await claim();

    expect(together.map((answer) => answer.status)).toContain(200);
    expect(retried.status).toBe(404);
    expect(await claimsOf(org)).toHaveLength(1);
  });

  it('is not written for a claim that fails', async () => {
    const { org, portalId, browser, key, other } = await guestBooking();
    const owner = await signedIn(org, portalId);
    const someone = await signedIn(org, portalId, 'Someone');
    const onOther = await signedIn(org, other.portalId);

    const refused = await Promise.all([
      send(other.browser, 'POST', '/me/bookings/claim', { customer: onOther.token, key }),
      send(browser, 'POST', '/me/bookings/claim', { key }),
      send(browser, 'POST', '/me/bookings/claim', {
        customer: owner.token,
        key: `tgk_${'C'.repeat(43)}`,
      }),
    ]);

    expect(refused.map((answer) => answer.status)).toEqual([404, 401, 404]);
    expect(await claimsOf(org)).toEqual([]);

    await send(browser, 'POST', '/me/bookings/claim', { customer: owner.token, key });

    const late = await send(browser, 'POST', '/me/bookings/claim', {
      customer: someone.token,
      key,
    });

    expect(late.status).toBe(404);
    expect(await claimsOf(org)).toHaveLength(1);
  });

  it('stays in the organisation whose booking was claimed', async () => {
    const first = await guestBooking();
    const second = await guestBooking();
    const { token } = await signedIn(first.org, first.portalId);

    await send(first.browser, 'POST', '/me/bookings/claim', { customer: token, key: first.key });

    expect(await claimsOf(first.org)).toHaveLength(1);
    expect(await claimsOf(second.org)).toEqual([]);
  });
});
