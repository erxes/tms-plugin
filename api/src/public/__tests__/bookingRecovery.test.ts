import { eq } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { guestKeys } from '#/db/schema/guestKeys.ts';
import { auditEntriesOf, clientAs } from '#/test/helpers.ts';
import { browserToken, guestOrder, idOf, sender, signedIn, sites } from './access.ts';
import { shop, text, tokens, usePortalApi } from './portal.ts';

const { at, call } = usePortalApi();
const send = sender(() => at.base);

const legacy = async () => {
  const site = await sites();
  const made = await call(site.key, 'POST', '/bookings', guestOrder(site.departure.id));
  const id = idOf(made);
  const traveller = await signedIn(site.org, site.portalId);

  const issue = {
    id,
    customerId: traveller.id,
    verified: true,
    verificationReference: 'CASE-123',
  } as const;

  expect(made.status).toBe(200);
  expect(made.body.accessKey).toBeNull();

  return { ...site, id, number: text(made.body.number), traveller, issue };
};

it('recovers only the selected booking to the verified account and audits the change', async () => {
  const { browser, channel, client, departure, id, issue, key, number, org, portalId, traveller } =
    await legacy();

  await client.payments.record({ bookingId: id, amount: 1000, note: 'Test deposit' });

  const { updatedAt: previousUpdate, ...before } = await client.bookings.get({ id });
  const second = await call(key, 'POST', '/bookings', guestOrder(departure.id));
  const recovered = () => call(key, 'GET', `/me/bookings/${number}`, undefined, traveller.token);

  expect(before.payments).toHaveLength(1);
  expect((await recovered()).status).toBe(404);

  const beforeIssue = Date.now();
  const { code, expiresAt } = await client.bookings.issueRecovery(issue);

  expect(expiresAt.getTime()).toBeGreaterThanOrEqual(beforeIssue + 30 * 60_000);
  expect(expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60_000);

  const claim = () =>
    send(browser, 'POST', '/me/bookings/claim', { customer: traveller.token, key: code });

  expect((await send(browser, 'GET', `/bookings/${id}`, { key: code })).status).toBe(404);
  expect(
    (await send(browser, 'POST', `/bookings/${id}/bank-transfer`, { key: code, body: {} })).status,
  ).toBe(404);

  const results = await Promise.all([claim(), claim()]);

  expect(results.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([200, 404]);
  expect((await claim()).status).toBe(404);
  expect((await recovered()).body.number).toBe(number);
  expect(
    (await call(key, 'GET', `/me/bookings/${text(second.body.number)}`, undefined, traveller.token))
      .status,
  ).toBe(404);
  const { updatedAt, ...unchanged } = await client.bookings.get({ id });

  expect(updatedAt >= previousUpdate).toBe(true);
  expect(unchanged).toEqual({ ...before, ownerCustomerId: traveller.id });
  expect(await auditEntriesOf(org, 'tms.booking.recovery_issued')).toEqual([
    expect.objectContaining({
      actor_user_id: `user-${org}`,
      target_id: id,
    }),
  ]);
  expect(JSON.stringify(await auditEntriesOf(org, 'tms.booking.recovery_issued'))).not.toContain(
    code,
  );
  expect(await auditEntriesOf(org, 'tms.booking.recovered')).toEqual([
    expect.objectContaining({ target_id: id, changes: { ownerCustomerId: [null, traveller.id] } }),
  ]);
  const rejected = await auditEntriesOf(org, 'tms.booking.recovery_rejected');

  expect(rejected).toHaveLength(2);
  expect(rejected[0]).toMatchObject({
    target_type: 'channel',
    target_id: channel.id,
    target_label: null,
    changes: null,
    metadata: { customerId: traveller.id, portalId },
  });
  expect(JSON.stringify(rejected)).not.toContain(code);
  expect(JSON.stringify(rejected)).not.toContain(id);
  expect(await client.bookings.guestAccess({ id })).toEqual({
    state: 'owned',
    portalId,
    keyId: null,
  });
});

it('refuses unauthorized staff, other tenants, other channels and other accounts', async () => {
  const { browser, client, id, issue, org, other, portalId, traveller } = await legacy();
  const stranger = await signedIn(org, portalId);
  const foreign = await shop();
  const foreignTraveller = await signedIn(foreign.org, foreign.portalId);
  const sameCustomerOtherPortal = await tokens().customer(org, traveller.id, other.portalId);
  const readOnly = clientAs(org, [PERMISSIONS.bookingView]);

  await expect(readOnly.bookings.issueRecovery(issue)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(
    foreign.client.bookings.issueRecovery({ ...issue, customerId: foreignTraveller.id }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(
    client.bookings.issueRecovery({ ...issue, customerId: foreignTraveller.id }),
  ).rejects.toMatchObject({ status: 404 });

  const { code } = await client.bookings.issueRecovery(issue);

  const claim = (access: string, customer?: string) =>
    send(access, 'POST', '/me/bookings/claim', { customer, key: code });

  expect((await claim(browser)).status).toBe(401);
  expect((await claim(browser, stranger.token)).status).toBe(404);
  expect((await claim(other.browser, sameCustomerOtherPortal)).status).toBe(404);
  expect(
    (await claim(await browserToken(foreign.org, foreign.portalId), foreignTraveller.token)).status,
  ).toBe(404);
  expect((await client.bookings.get({ id })).ownerCustomerId).toBeNull();
  expect((await claim(browser, traveller.token)).status).toBe(200);
  await expect(
    client.bookings.issueRecovery({ ...issue, customerId: stranger.id }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
});

it('rejects an expired code and revokes the previous code on reissue', async () => {
  const { browser, client, id, issue, org, portalId, traveller } = await legacy();
  const { code } = await client.bookings.issueRecovery(issue);

  const claim = (key: string) =>
    send(browser, 'POST', '/me/bookings/claim', { customer: traveller.token, key });

  await withOrg(org, (tx) =>
    tx
      .update(guestKeys)
      .set({ recoveryExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(guestKeys.bookingId, id)),
  );

  expect((await claim(code)).status).toBe(404);
  expect(await client.bookings.guestAccess({ id })).toMatchObject({
    state: 'recovery_expired',
    portalId,
  });

  const next = await client.bookings.issueRecovery(issue);
  const stranger = await signedIn(org, portalId);

  expect(await client.bookings.guestAccess({ id })).toMatchObject({
    state: 'recovery',
    portalId,
  });
  await expect(
    client.bookings.issueRecovery({ ...issue, customerId: stranger.id }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect((await claim(code)).status).toBe(404);
  expect((await claim(next.code)).status).toBe(200);
});

it('preserves a replacement recovery code when staff confirm an older revocation dialog', async () => {
  const { browser, client, id, issue, org, portalId, traveller } = await legacy();

  await client.bookings.issueRecovery({ ...issue, expectedPortalId: portalId });

  const { keyId } = await client.bookings.guestAccess({ id });
  const replacement = await client.bookings.issueRecovery({ ...issue, expectedPortalId: portalId });

  expect(keyId).toEqual(expect.any(String));
  expect(await client.bookings.revokeGuestKey({ id, expectedKeyId: keyId ?? '' })).toEqual({
    revoked: false,
  });
  expect(await auditEntriesOf(org, 'tms.booking.guest_key_revoked')).toEqual([]);
  expect(
    (
      await send(browser, 'POST', '/me/bookings/claim', {
        customer: traveller.token,
        key: replacement.code,
      })
    ).status,
  ).toBe(200);
});

it('refuses issuance when the booking no longer uses the portal staff verified', async () => {
  const { client, id, issue, org, other, portalId } = await legacy();

  await expect(
    client.bookings.issueRecovery({ ...issue, expectedPortalId: other.portalId }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(await auditEntriesOf(org, 'tms.booking.recovery_issued')).toEqual([]);
  expect(await client.bookings.guestAccess({ id })).toEqual({
    state: 'none',
    portalId,
    keyId: null,
  });
});
