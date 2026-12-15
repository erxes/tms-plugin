import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { serveApi } from '#/test/core-http.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  newOrg,
  openDeparture,
  people,
  where,
} from '#/test/helpers.ts';

serveApi();

const shop = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const { tour, departure } = await openDeparture(client, 20);

  return { org, client, tour, departure };
};

const booked = (client: Client, departureId: string, promoCode?: string, count = 2, phone = '') =>
  client.bookings.create({
    departureId,
    promoCode,
    contactName: 'Saraa Bold',
    contactPhone: phone || `+9769${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`,
    passengers: people(count),
  });

describe('promo codes', () => {
  it('takes a percent off a booking after its discount, and again as its passengers change', async () => {
    const { client, departure } = await shop();

    const code = await client.promotions.create({
      code: ' welcome10 ',
      name: 'Welcome',
      kind: 'percent',
      percent: 10,
    });

    expect(code).toMatchObject({ code: 'WELCOME10', uses: 0, state: 'live' });
    await expect(
      client.promotions.create({ code: 'WELCOME10', kind: 'percent', percent: 5 }),
    ).rejects.toThrow('Another promo code is WELCOME10');

    const booking = await booked(client, departure.id, 'welcome10');

    expect(booking.price).toMatchObject({
      subtotal: 2_000_000,
      promotion: { promotionId: code.id, code: 'WELCOME10', percent: 10, amount: 200_000 },
      total: 1_800_000,
    });
    expect(booking.totalAmount).toBe(1_800_000);

    await client.bookings.update({ id: booking.id, discount: 500_000 });
    await client.passengers.add({ bookingId: booking.id, firstName: 'Third' });

    const after = await client.bookings.get({ id: booking.id });

    expect(after.price).toMatchObject({
      subtotal: 3_000_000,
      discount: 500_000,
      promotion: { amount: 250_000 },
      total: 2_250_000,
    });
    expect(after.schedule.reduce((total, row) => total + row.amount, 0)).toBe(2_250_000);

    await client.bookings.update({ id: booking.id, promoCode: null });

    expect((await client.bookings.get({ id: booking.id })).price).toMatchObject({
      total: 2_500_000,
    });
    expect((await client.bookings.get({ id: booking.id })).price.promotion).toBeUndefined();
    expect(await client.promotions.get({ id: code.id })).toMatchObject({ uses: 0 });
  });

  it('counts uses on bookings not cancelled, overall and per traveller', async () => {
    const { client, departure } = await shop();

    const code = await client.promotions.create({
      code: 'ONCE',
      kind: 'amount',
      amount: 300_000,
      currency: 'MNT',
      usageLimit: 2,
      perCustomerLimit: 1,
    });

    const first = await booked(client, departure.id, 'ONCE', 2, '+97699110000');

    expect(first.price).toMatchObject({ promotion: { faceAmount: 300_000, amount: 300_000 } });
    await expect(booked(client, departure.id, 'ONCE', 1, '+97699110000')).rejects.toThrow(
      'This traveller has used this promo code as often as it allows',
    );

    await booked(client, departure.id, 'ONCE', 1, '+97699110001');

    expect(await client.promotions.get({ id: code.id })).toMatchObject({
      uses: 2,
      state: 'used_up',
    });
    await expect(booked(client, departure.id, 'ONCE', 1, '+97699110002')).rejects.toThrow(
      'This promo code has been used up',
    );

    await client.bookings.cancel({ id: first.id, reason: 'Changed plans' });

    await expect(booked(client, departure.id, 'ONCE', 1, '+97699110002')).resolves.toMatchObject({
      promotionId: code.id,
    });
  });

  it('refuses a code off, out of its dates, for another tour or currency, or under its minimum', async () => {
    const { client, departure, tour } = await shop();
    const other = await openDeparture(client, 5);

    const make = (code: string, terms: Record<string, unknown>) =>
      client.promotions.create({ code, kind: 'percent', percent: 5, ...terms });

    await make('OFF', { active: false });
    await make('LATER', { validFrom: daysFromNow(3) });
    await make('PAST', { validUntil: daysFromNow(-1) });
    await make('OTHERTOUR', { tourId: other.tour.id });
    await make('USD', { kind: 'amount', percent: null, amount: 1000, currency: 'USD' });
    await make('BIG', { minSubtotal: 5_000_000, currency: 'MNT' });
    await make('MINE', { tourId: tour.id, minSubtotal: 1_000_000, currency: 'MNT' });

    const refusals = {
      OFF: 'This promo code is switched off',
      LATER: 'This promo code starts on',
      PAST: 'This promo code ended on',
      OTHERTOUR: 'This promo code is not for this tour',
      USD: 'This promo code is for bookings in USD',
      BIG: 'This promo code needs a booking of at least',
      NOPE: 'No promo code NOPE',
    };

    for (const [code, refusal] of Object.entries(refusals)) {
      await expect(booked(client, departure.id, code)).rejects.toThrow(refusal);
    }

    await expect(booked(client, departure.id, 'MINE')).resolves.toMatchObject({
      totalAmount: 1_900_000,
    });

    const states = await client.promotions.list({});

    expect(Object.fromEntries(states.items.map((row) => [row.code, row.state]))).toMatchObject({
      OFF: 'disabled',
      LATER: 'upcoming',
      PAST: 'expired',
      MINE: 'live',
    });
    expect(
      (await client.promotions.list({ filter: where('subject.state', 'expired') })).items,
    ).toEqual([expect.objectContaining({ code: 'PAST' })]);
    expect(
      (await client.promotions.list({ sort: { by: 'code', direction: 'asc' } })).items
        .map((row) => row.code)
        .slice(0, 2),
    ).toEqual(['BIG', 'LATER']);
    expect((await client.promotions.list({ search: 'tour' })).items).toEqual([
      expect.objectContaining({ code: 'OTHERTOUR' }),
    ]);
  });

  it('keeps a confirmed booking’s price, and a used code its code and kind', async () => {
    const { client, departure } = await shop();
    const code = await client.promotions.create({ code: 'SPRING', kind: 'percent', percent: 20 });
    const booking = await booked(client, departure.id);

    await client.bookings.update({ id: booking.id, promoCode: 'spring' });
    expect((await client.bookings.get({ id: booking.id })).totalAmount).toBe(1_600_000);

    await client.bookings.confirm({ id: booking.id });
    await expect(client.bookings.update({ id: booking.id, promoCode: null })).rejects.toThrow(
      'A confirmed booking keeps its price',
    );
    await expect(
      client.promotions.update({ id: code.id, code: 'SUMMER', kind: 'percent', percent: 20 }),
    ).rejects.toThrow('A used promo code keeps its code and kind');
    await expect(client.promotions.update({ id: code.id, active: false })).resolves.toMatchObject({
      state: 'disabled',
      uses: 1,
    });
    expect((await client.bookings.get({ id: booking.id })).totalAmount).toBe(1_600_000);
  });

  it('lets a booking clerk apply a code but only price managers make one, and other organisations see none', async () => {
    const { org, client, departure } = await shop();

    await client.promotions.create({ code: 'STAFF5', kind: 'percent', percent: 5 });

    const clerk = clientAs(org, [
      PERMISSIONS.view,
      PERMISSIONS.bookingView,
      PERMISSIONS.bookingManage,
    ]);

    await expect(booked(clerk, departure.id, 'STAFF5')).resolves.toMatchObject({
      totalAmount: 1_900_000,
    });
    await expect(
      clerk.promotions.create({ code: 'MINE', kind: 'percent', percent: 50 }),
    ).rejects.toMatchObject({ status: 403 });
    expect((await clerk.promotions.list({})).items).toHaveLength(1);
    await expect(clientAs(newOrg()).promotions.list({})).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
  });
});
