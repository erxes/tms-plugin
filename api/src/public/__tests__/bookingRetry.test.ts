import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { bookings, holds } from '#/db/schema/bookings.ts';
import { daysFromNow } from '#/test/helpers.ts';
import { guestOrder, idOf, sender, sites } from './access.ts';
import { shop, usePortalApi } from './portal.ts';

const { at, call } = usePortalApi();
const send = sender(() => at.base);

const place = (key: string, departureId: string) =>
  call(key, 'POST', '/capacity-holds', { departureId, seats: 1, idempotencyKey: randomUUID() });

it('retries a booking after its response is lost and serializes concurrent retries', async () => {
  const { browser, departure, client } = await sites();
  const order = guestOrder(departure.id);

  // A forwarding client loses the successful reply before the traveller gets it.
  const lost = await fetch(`${at.base}/bookings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-portal-token': browser,
      origin: 'https://tours.example.mn',
    },
    body: JSON.stringify(order),
  });

  expect(lost.status).toBe(200);
  await lost.body?.cancel();

  const [first, second] = await Promise.all([
    send(browser, 'POST', '/bookings', { body: order }),
    send(browser, 'POST', '/bookings', { body: order }),
  ]);

  expect([first.status, second.status]).toEqual([200, 200]);
  expect(first.body).toEqual(second.body);

  const listed = await client.bookings.list({ departureId: departure.id });

  expect(listed.items).toEqual([expect.objectContaining({ id: idOf(first) })]);
});

it('refuses a retry with a different hold, departure, traveller or immutable term', async () => {
  const { key, client, departure } = await shop();

  const next = await client.departures.create({
    tourId: departure.tourId,
    startDate: daysFromNow(40),
    capacity: 10,
  });

  await client.departures.open({ id: next.id });
  const hold = await place(key, departure.id);
  const other = await place(key, departure.id);
  const order = { ...guestOrder(departure.id), holdId: idOf(hold) };
  const made = await call(key, 'POST', '/bookings', order);

  expect(made.status).toBe(200);

  for (const change of [
    { holdId: idOf(other) },
    { idempotencyKey: randomUUID() },
    { departureId: next.id },
    { passengers: [{ firstName: 'Different traveller' }] },
    { contactName: 'Different booking contact' },
  ]) {
    const mismatch = await call(key, 'POST', '/bookings', { ...order, ...change });

    expect(mismatch.status).toBe(409);
    expect(mismatch.body).toMatchObject({
      message: 'This booking request does not match the original booking',
      data: { code: 'BOOKING_RETRY_MISMATCH' },
    });
  }

  const stillAvailable = await call(key, 'GET', `/capacity-holds/${idOf(other)}`);

  expect(stillAvailable.body.live).toBe(true);
  expect(idOf(await call(key, 'POST', '/bookings', order))).toBe(idOf(made));
});

it('keeps hold and booking retries within their tenant and channel', async () => {
  const { key, other, departure } = await sites();
  const foreign = await shop();
  const hold = await place(key, departure.id);
  const order = { ...guestOrder(departure.id), holdId: idOf(hold) };
  const made = await call(key, 'POST', '/bookings', order);

  expect(made.status).toBe(200);
  expect((await call(other.key, 'POST', '/bookings', order)).status).toBe(404);
  expect((await call(foreign.key, 'POST', '/bookings', order)).status).toBe(404);
  expect((await call(other.key, 'GET', `/bookings/${idOf(made)}`)).status).toBe(404);
  expect((await call(foreign.key, 'GET', `/bookings/${idOf(made)}`)).status).toBe(404);

  const newOrder = { ...order, holdId: undefined };
  const sameKey = await call(other.key, 'POST', '/bookings', newOrder);

  const otherTenant = await call(foreign.key, 'POST', '/bookings', {
    ...newOrder,
    departureId: foreign.departure.id,
  });

  expect([sameKey.status, otherTenant.status]).toEqual([200, 200]);
  expect(new Set([idOf(made), idOf(sameKey), idOf(otherTenant)]).size).toBe(3);
});

it('only replays an already consumed hold for its original request and refuses to sell expired seats', async () => {
  const { key, org, departure } = await shop();
  const hold = await place(key, departure.id);
  const expires = await place(key, departure.id);
  const order = guestOrder(departure.id);

  const confirm = (id: string, body = order) =>
    call(key, 'POST', `/capacity-holds/${id}/confirm`, body);

  const first = await confirm(idOf(hold));
  const replay = await confirm(idOf(hold));
  const mismatch = await confirm(idOf(hold), { ...order, contactName: 'Another contact' });

  expect(first.body.status).toBe('confirmed');
  expect(idOf(replay)).toBe(idOf(first));
  expect(mismatch.status).toBe(409);

  const heldOrder = guestOrder(departure.id);

  const pending = await call(key, 'POST', '/bookings', {
    ...heldOrder,
    holdId: idOf(expires),
  });

  await withOrg(org, (tx) =>
    tx
      .update(holds)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(holds.id, idOf(expires))),
  );

  expect(pending.body.status).toBe('on_hold');
  expect((await confirm(idOf(expires), heldOrder)).status).toBe(409);
  expect((await call(key, 'GET', `/bookings/${idOf(pending)}`)).body.status).toBe('on_hold');
});

it('fails closed when the old booking has no record of the original request', async () => {
  const { key, org, client, departure } = await shop();
  const order = guestOrder(departure.id);
  const made = await call(key, 'POST', '/bookings', order);
  const id = idOf(made);

  expect(made.status).toBe(200);
  await withOrg(org, (tx) =>
    tx.update(bookings).set({ requestFingerprint: null }).where(eq(bookings.id, id)),
  );

  expect((await call(key, 'POST', '/bookings', order)).status).toBe(409);
  expect((await client.bookings.list({ departureId: departure.id })).items).toEqual([
    expect.objectContaining({ id }),
  ]);
});
