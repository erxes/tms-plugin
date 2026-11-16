import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { ApiScope } from '#/db/schema/distribution.ts';
import type { Plan } from '#/public/caller.ts';
import { createApp } from '#/server.ts';
import { type Client, clientAs, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

const ALL_SCOPES: ApiScope[] = [
  'catalog:read',
  'bookings:read',
  'bookings:write',
  'bookings:confirm',
];

const plans = new Map<string, Plan>();
let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

beforeAll(async () => {
  const app = createApp({
    planOf: async (orgId) => plans.get(orgId) ?? { tier: 'pro', access: 'full' },
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}/api/v1`;
});

afterAll(() => {
  server.close();
});

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

const call = async (key: string, method: string, path: string, body?: unknown): Promise<Answer> => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const parsed: unknown = await response.json().catch(() => ({}));

  return {
    status: response.status,
    body: typeof parsed === 'object' && parsed !== null ? { ...parsed } : {},
  };
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const channelWithKey = async (client: Client, name: string, scopes = ALL_SCOPES) => {
  const channel = await client.channels.create({ name, kind: 'website', commissionPercent: 5 });
  const { key, id } = await client.apiKeys.create({ channelId: channel.id, name, scopes });

  return { channel, key, keyId: id };
};

const shop = async (capacity = 10, allocation: number | null = null) => {
  const org = newOrg();
  const client = clientAs(org);
  const { tour, departure } = await openDeparture(client, capacity);
  const { channel, key, keyId } = await channelWithKey(client, 'Website');

  await client.listings.save({ channelId: channel.id, tourId: tour.id, allocation });

  return { org, client, tour, departure, channel, key, keyId };
};

describe('public API', () => {
  it('lets in only a live key of an active channel', async () => {
    const { client, channel, key, keyId, org } = await shop();
    const forged = `tmsk.${Buffer.from(newOrg()).toString('base64url')}.${key.split('.')[2] ?? ''}`;

    expect((await fetch(`${base}/tours`)).status).toBe(401);
    expect((await call('nonsense', 'GET', '/tours')).status).toBe(401);
    expect((await call(forged, 'GET', '/tours')).status).toBe(401);
    expect((await call(key, 'GET', '/tours')).status).toBe(200);

    const short = await client.apiKeys.create({
      channelId: channel.id,
      name: 'Short',
      scopes: ['catalog:read'],
      expiresAt: new Date(Date.now() + 400),
    });

    expect((await call(short.key, 'GET', '/tours')).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await call(short.key, 'GET', '/tours')).status).toBe(401);

    await client.apiKeys.revoke({ id: keyId });

    expect((await call(key, 'GET', '/tours')).status).toBe(401);

    const second = await client.apiKeys.create({
      channelId: channel.id,
      name: 'Second',
      scopes: ['catalog:read'],
    });

    expect((await call(second.key, 'GET', '/tours')).status).toBe(200);

    await client.channels.update({ id: channel.id, active: false });

    expect((await call(second.key, 'GET', '/tours')).status).toBe(401);

    plans.set(org, { tier: null, access: 'off' });
    await client.channels.update({ id: channel.id, active: true });

    expect((await call(second.key, 'GET', '/tours')).status).toBe(403);
  });

  it('shows a channel only what is listed for it, with the seats it can still sell', async () => {
    const { client, tour, departure, key } = await shop(10, 4);
    const other = await openDeparture(client, 10);

    const draft = await client.departures.create({
      tourId: tour.id,
      startDate: departure.startDate,
      capacity: 5,
    });

    const tours = await call(key, 'GET', '/tours');

    expect(tours.body).toMatchObject({ items: [{ id: tour.id, name: tour.name }] });
    expect(JSON.stringify(tours.body)).not.toContain('createdBy');
    expect((await call(key, 'GET', `/tours/${other.tour.id}`)).status).toBe(404);
    expect((await call(key, 'GET', `/tours/${tour.id}`)).body).toMatchObject({
      id: tour.id,
      itinerary: [{ dayNumber: 1 }, { dayNumber: 2 }, { dayNumber: 3 }],
    });

    const departures = await call(key, 'GET', `/departures?tourId=${tour.id}&limit=10`);

    expect(departures.body).toMatchObject({
      items: [{ id: departure.id, currency: 'MNT', availableSeats: 4, soldOut: false }],
      nextCursor: null,
    });
    expect((await call(key, 'GET', `/departures/${draft.id}`)).status).toBe(404);
    expect((await call(key, 'GET', `/departures/${other.departure.id}`)).status).toBe(404);

    await client.bookings.create({ departureId: departure.id, passengers: people(8) });

    expect(
      (await call(key, 'GET', `/availability?departureId=${departure.id}&seats=3`)).body,
    ).toEqual({ departureId: departure.id, seats: 3, availableSeats: 2, available: false });
  });

  it('quotes, holds, books, confirms and cancels through the channel', async () => {
    const { org, client, departure, channel, key } = await shop(10);

    const quote = await call(key, 'POST', '/quotes', {
      departureId: departure.id,
      passengers: [{ passengerType: 'adult' }, { passengerType: 'child' }],
    });

    expect(quote.body).toMatchObject({
      total: 1_600_000,
      currency: 'MNT',
      commissionPercent: 5,
      commission: 80_000,
    });

    const hold = await call(key, 'POST', '/capacity-holds', {
      departureId: departure.id,
      seats: 2,
      idempotencyKey: 'cart-0001',
    });

    expect(hold).toMatchObject({ status: 200, body: { seats: 2, live: true, status: 'active' } });
    expect(
      (
        await call(key, 'POST', '/capacity-holds', {
          departureId: departure.id,
          seats: 2,
          idempotencyKey: 'cart-0001',
        })
      ).body.id,
    ).toBe(hold.body.id);

    const order = {
      departureId: departure.id,
      holdId: hold.body.id,
      contactName: 'Bat',
      contactEmail: 'bat@example.com',
      passengers: [
        { firstName: 'Bat', documentNumber: 'E1234567' },
        { firstName: 'Tuya', passengerType: 'child' },
      ],
      idempotencyKey: 'order-0001',
    };

    const booking = await call(key, 'POST', '/bookings', order);

    expect(booking).toMatchObject({
      status: 200,
      body: {
        status: 'on_hold',
        channel: 'website',
        channelId: channel.id,
        totalAmount: 1_600_000,
      },
    });
    expect((await call(key, 'POST', '/bookings', order)).body.id).toBe(booking.body.id);

    const id = text(booking.body.id);

    expect(
      (await call(key, 'PATCH', `/bookings/${id}`, { externalReference: 'WEB-77' })).body,
    ).toMatchObject({ externalReference: 'WEB-77' });
    expect((await call(key, 'POST', `/bookings/${id}/confirm`)).body).toMatchObject({
      status: 'confirmed',
    });
    expect((await call(key, 'POST', `/bookings/${id}/confirm`)).body).toMatchObject({
      status: 'confirmed',
    });
    const detail = await call(key, 'GET', `/bookings/${id}`);

    expect(detail.body).toMatchObject({
      number: 'TB-000001',
      customerName: 'Bat',
      customerEmail: 'bat@example.com',
    });
    expect(JSON.stringify(detail.body.passengers)).toContain('"documentNumber":"E1234567"');
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      confirmedSeats: 2,
      heldSeats: 0,
    });

    const cancelled = await call(key, 'POST', `/bookings/${id}/cancel`, {
      reason: 'Changed plans',
    });

    expect(cancelled.body).toMatchObject({ status: 'cancelled', refundDue: 0 });
    expect((await call(key, 'POST', `/bookings/${id}/cancel`, { reason: 'Again' })).status).toBe(
      200,
    );
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      confirmedSeats: 0,
      availableSeats: 10,
    });
    expect(
      (await eventsOf(org)).find((event) => event.type === 'tms.booking.created')?.payload,
    ).toMatchObject({ channelId: channel.id });
  });

  it('turns a hold straight into a confirmed booking, once', async () => {
    const { client, departure, key } = await shop(10);

    const hold = await call(key, 'POST', '/capacity-holds', {
      departureId: departure.id,
      seats: 1,
    });

    const path = `/capacity-holds/${text(hold.body.id)}/confirm`;

    const order = {
      contactName: 'Saraa',
      passengers: [{ firstName: 'Saraa' }, { firstName: 'Od' }],
    };

    const first = await call(key, 'POST', path, order);

    expect(first).toMatchObject({ status: 200, body: { status: 'confirmed' } });
    expect((await call(key, 'POST', path, order)).body.id).toBe(first.body.id);
    expect((await call(key, 'POST', `/capacity-holds/${text(hold.body.id)}/release`)).status).toBe(
      409,
    );
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      confirmedSeats: 2,
      heldSeats: 0,
    });
  });

  it('refuses what a key has no scope for, and bad input', async () => {
    const { client, departure, channel, key } = await shop(10);

    const reader = await client.apiKeys.create({
      channelId: channel.id,
      name: 'Read only',
      scopes: ['catalog:read', 'bookings:write'],
    });

    const order = { departureId: departure.id, passengers: [{ firstName: 'Bat' }] };
    const booking = await call(reader.key, 'POST', '/bookings', order);

    expect(booking.status).toBe(200);
    expect((await call(reader.key, 'GET', `/bookings/${text(booking.body.id)}`)).status).toBe(403);
    expect(
      (await call(reader.key, 'POST', `/bookings/${text(booking.body.id)}/confirm`)).status,
    ).toBe(403);
    expect((await call(key, 'POST', '/bookings', { ...order, passengers: [] })).status).toBe(400);
    expect((await call(key, 'GET', '/departures?limit=0')).status).toBe(400);
  });

  it('never shows one channel the bookings and holds of another, or of the office', async () => {
    const { client, tour, departure, key } = await shop(10);
    const rival = await channelWithKey(client, 'Rival');

    await client.listings.save({ channelId: rival.channel.id, tourId: tour.id });

    const mine = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      passengers: [{ firstName: 'Bat' }],
      idempotencyKey: 'same-key-1',
    });

    const office = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const theirs = await call(rival.key, 'POST', '/bookings', {
      departureId: departure.id,
      passengers: [{ firstName: 'Dorj' }],
      idempotencyKey: 'same-key-1',
    });

    expect(theirs.body.id).not.toBe(mine.body.id);

    for (const path of [`/bookings/${text(mine.body.id)}`, `/bookings/${office.id}`]) {
      expect((await call(rival.key, 'GET', path)).status).toBe(404);
    }

    expect(
      (await call(rival.key, 'POST', `/bookings/${text(mine.body.id)}/cancel`, { reason: 'No' }))
        .status,
    ).toBe(404);
    expect((await call(rival.key, 'GET', `/capacity-holds/${text(mine.body.holdId)}`)).status).toBe(
      404,
    );
    expect(
      (
        await call(rival.key, 'POST', '/bookings', {
          departureId: departure.id,
          holdId: mine.body.holdId,
          passengers: [{ firstName: 'Dorj' }],
        })
      ).status,
    ).toBe(409);
  });

  it('reads but does not change while the organisation is read-only', async () => {
    const { org, departure, key } = await shop(10);

    plans.set(org, { tier: 'free', access: 'read_only' });

    expect((await call(key, 'GET', `/departures/${departure.id}`)).status).toBe(200);
    expect(
      (await call(key, 'POST', '/capacity-holds', { departureId: departure.id, seats: 1 })).status,
    ).toBe(403);
  });
});
