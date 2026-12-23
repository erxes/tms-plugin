import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { dayIn } from '#/lib/days.ts';
import { daysFromNow } from '#/test/helpers.ts';
import { LIMITS } from '#/public/http.ts';
import { channelOnPortal, shop, text, usePortalApi } from './portal.ts';

const { call, book } = usePortalApi();

const OFFICE_ONLY = ['"notes"', '"createdBy"', '"agentName"', '"itineraryId"', '"invoiceId"'];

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

  it('refuses a phone that is no number and a birth date still to come', async () => {
    const { client, departure, key } = await shop(4);

    const order = (contactPhone: string, passenger: Record<string, unknown> = {}) =>
      call(key, 'POST', '/bookings', {
        departureId: departure.id,
        contactName: 'Bat Dorj',
        contactEmail: 'bat@example.mn',
        contactPhone,
        passengers: [{ firstName: 'Bat', ...passenger }],
      });

    const refused = await Promise.all([
      order('abc'),
      order('99001122', { phone: 'abc' }),
      order('99001122', { birthDate: daysFromNow(2) }),
    ]);

    expect(refused.map((answer) => answer.status)).toEqual([400, 400, 400]);

    const booked = await order('+976 9900-1122', {
      phone: '',
      // Born today, where the day is furthest on.
      birthDate: dayIn('Etc/GMT-14'),
    });

    expect(booked.status).toBe(200);
    await expect(client.bookings.get({ id: text(booked.body.id) })).resolves.toMatchObject({
      customerPhone: '+97699001122',
    });
  });

  it('finds a booking only by its number and email, for its own channel, without office notes', async () => {
    const { org, client, tour, departure, key } = await shop(10);
    const rival = await channelOnPortal(org, client, 'Rival');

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

  it('shows a found booking without passport details, even typed in lower case', async () => {
    const { departure, key } = await shop(10);
    const made = await book(key, departure.id);

    const found = await call(key, 'POST', '/bookings/find', {
      number: text(made.body.number).toLowerCase(),
      email: 'bat@example.mn',
    });

    expect(found.status).toBe(200);
    expect(found.body).toMatchObject({ passengers: [{ firstName: 'Guest 0' }, {}] });
    expect(JSON.stringify(found.body)).not.toContain('PASS-0');
    expect(JSON.stringify(found.body)).not.toContain('1990-01-01');
  });

  it('lets a traveller pay while someone guesses booking numbers', async () => {
    const { departure, key } = await shop(10);
    const made = await book(key, departure.id);

    const guesses = await Promise.all(
      Array.from({ length: LIMITS.changes + 1 }, (_, at) =>
        call(key, 'POST', '/bookings/find', { number: `TB-${at}`, email: 'x@example.mn' }),
      ),
    );

    expect(guesses.filter((answer) => answer.status === 429)).toHaveLength(
      LIMITS.changes + 1 - LIMITS.lookups,
    );
    expect((await call(key, 'POST', `/bookings/${text(made.body.id)}/payments`, {})).status).toBe(
      200,
    );
  });
});
