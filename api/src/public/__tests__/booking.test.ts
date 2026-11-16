import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { payInvoice } from '#/test/fake-payments.ts';
import { channelWithKey, shop, text, useWebsiteApi } from './website.ts';

const { call } = useWebsiteApi();

const OFFICE_ONLY = ['"notes"', '"createdBy"', '"agentName"', '"itineraryId"', '"invoiceId"'];

const book = async (key: string, departureId: string, seats = 2) =>
  call(key, 'POST', '/bookings', {
    departureId,
    contactName: 'Bat',
    contactEmail: 'Bat@Example.mn',
    notes: 'From the website',
    passengers: Array.from({ length: seats }, (_, at) => ({ firstName: `Guest ${at}` })),
  });

describe('website bookings', () => {
  it('never sells more seats than the departure has, however many holds arrive at once', async () => {
    const { departure, key } = await shop(10);

    const answers = await Promise.all(
      Array.from({ length: 16 }, () =>
        call(key, 'POST', '/capacity-holds', { departureId: departure.id, seats: 1 }),
      ),
    );

    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(10);
    expect(answers.filter((answer) => answer.status === 409)).toHaveLength(6);
    expect((await call(key, 'GET', `/departures/${departure.id}`)).body).toMatchObject({
      availableSeats: 0,
      soldOut: true,
    });
  });

  it('gives a lapsed hold’s seats to the next buyer', async () => {
    const { org, departure, key } = await shop(4);

    const first = await call(key, 'POST', '/capacity-holds', {
      departureId: departure.id,
      seats: 4,
    });

    expect(
      (await call(key, 'POST', '/capacity-holds', { departureId: departure.id, seats: 1 })).status,
    ).toBe(409);

    await withOrg(org, (tx) =>
      tx.update(holds).set({ expiresAt: sql`now() - interval '1 minute'` }),
    );

    expect((await call(key, 'GET', `/capacity-holds/${text(first.body.id)}`)).body).toMatchObject({
      live: false,
    });
    expect(
      (await call(key, 'POST', '/capacity-holds', { departureId: departure.id, seats: 4 })).status,
    ).toBe(200);
    expect(
      (
        await call(key, 'POST', `/capacity-holds/${text(first.body.id)}/confirm`, {
          passengers: [{ firstName: 'Late' }],
        })
      ).status,
    ).toBe(409);
  });

  it('finds a booking only by its number and email, for its own channel, without office notes', async () => {
    const { client, tour, departure, key } = await shop(10);
    const rival = await channelWithKey(client, 'Rival');

    await client.listings.save({ channelId: rival.channel.id, tourId: tour.id });

    const made = await book(key, departure.id);

    await client.bookings.update({ id: text(made.body.id), notes: 'Owes us a favour' });

    const number = text(made.body.number);
    const found = await call(key, 'POST', '/bookings/find', { number, email: 'bat@example.mn' });

    expect(found.status).toBe(200);
    expect(found.body).toMatchObject({ id: made.body.id, passengers: [{}, {}] });

    for (const field of OFFICE_ONLY) {
      expect(JSON.stringify(found.body)).not.toContain(field);
      expect(JSON.stringify(made.body)).not.toContain(field);
    }

    const wrong = await call(key, 'POST', '/bookings/find', { number, email: 'other@example.mn' });

    const elsewhere = await call(rival.key, 'POST', '/bookings/find', {
      number,
      email: 'bat@example.mn',
    });

    expect([wrong.status, elsewhere.status]).toEqual([404, 404]);
    expect(wrong.body.message).toBe(elsewhere.body.message);
  });

  it('asks for the deposit once however often the website retries, then the rest', async () => {
    const { org, client, departure, key } = await shop(10);
    const made = await book(key, departure.id);
    const id = text(made.body.id);
    const total = Number(made.body.totalAmount);

    await client.bookings.update({ id, depositAmount: 300_000 });

    const tries = await Promise.all(
      Array.from({ length: 4 }, () =>
        call(key, 'POST', `/bookings/${id}/payments`, { part: 'deposit' }),
      ),
    );

    expect(new Set(tries.map((answer) => answer.body.id)).size).toBe(1);
    expect(tries[0]?.body).toMatchObject({ amount: 300_000, status: 'pending' });

    const again = await call(key, 'POST', `/bookings/${id}/payments`, { part: 'deposit' });

    expect(again.body.id).toBe(tries[0]?.body.id);

    const [payment] = (await client.bookings.get({ id })).payments;

    payInvoice(org, payment?.invoiceId ?? '');
    await client.payments.refresh({ paymentId: payment?.id ?? '' });

    expect((await call(key, 'POST', `/bookings/${id}/payments`, { part: 'deposit' })).status).toBe(
      409,
    );

    const rest = await call(key, 'POST', `/bookings/${id}/payments`, {});

    expect(rest.body).toMatchObject({ amount: total - 300_000 });
    expect(rest.body.id).not.toBe(payment?.id);
  });

  it('refuses to take money for a cancelled booking or another channel’s', async () => {
    const { client, tour, departure, key } = await shop(10);
    const rival = await channelWithKey(client, 'Rival');

    await client.listings.save({ channelId: rival.channel.id, tourId: tour.id });

    const made = await book(key, departure.id);
    const id = text(made.body.id);

    expect((await call(rival.key, 'POST', `/bookings/${id}/payments`, {})).status).toBe(404);

    await call(key, 'POST', `/bookings/${id}/cancel`, { reason: 'Changed plans' });

    expect((await call(key, 'POST', `/bookings/${id}/payments`, {})).status).toBe(409);
  });
});
