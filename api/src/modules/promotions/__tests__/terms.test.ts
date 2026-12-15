import { describe, expect, it } from 'vite-plus/test';
import {
  auditEntriesOf,
  clientAs,
  daysFromNow,
  newOrg,
  openDeparture,
  people,
  where,
} from '#/test/helpers.ts';
import { serveApi } from '#/test/core-http.ts';

serveApi();

/** An organisation on UTC, so its today is the tests' today, with an open departure. */
const shop = async () => {
  const org = newOrg();
  const client = clientAs(org);

  await client.settings.update({ timezone: 'UTC' });

  const { tour, departure } = await openDeparture(client, 20);

  return { org, client, tour, departure };
};

const contact = { contactName: 'Saraa Bold', contactPhone: '+97699001122' };

describe('promo code terms', () => {
  it('keeps only what the kind uses, and refuses terms that do not add up', async () => {
    const { client } = await shop();

    await expect(
      client.promotions.create({ code: 'PCT', kind: 'percent', percent: 10, amount: 500 }),
    ).resolves.toMatchObject({ percent: 10, amount: null });
    await expect(
      client.promotions.create({
        code: 'AMT',
        kind: 'amount',
        percent: 10,
        amount: 500,
        currency: 'MNT',
      }),
    ).resolves.toMatchObject({ percent: null, amount: 500 });

    const refused = {
      'Give the percent the code takes off': { kind: 'percent' },
      'Give the amount the code takes off and its currency': { kind: 'amount', currency: 'MNT' },
      'Give the currency of the minimum booking': { kind: 'percent', percent: 5, minSubtotal: 1 },
      'The code ends before it starts': {
        kind: 'percent',
        percent: 5,
        validFrom: daysFromNow(5),
        validUntil: daysFromNow(4),
      },
      'No such tour': { kind: 'percent', percent: 5, tourId: crypto.randomUUID() },
    } as const;

    for (const [reason, terms] of Object.entries(refused)) {
      await expect(client.promotions.create({ code: 'BAD', ...terms })).rejects.toThrow(reason);
    }

    await expect(
      client.promotions.create({ code: 'NOCUR', kind: 'amount', amount: 500 }),
    ).rejects.toThrow('Give the amount the code takes off and its currency');
    await expect(
      client.promotions.create({
        code: 'WEEK',
        kind: 'percent',
        percent: 5,
        validFrom: daysFromNow(1),
        validUntil: daysFromNow(7),
      }),
    ).resolves.toMatchObject({ validFrom: daysFromNow(1), validUntil: daysFromNow(7) });
    await expect(
      client.promotions.create({
        code: 'OPEN',
        kind: 'percent',
        percent: 5,
        validFrom: daysFromNow(2),
      }),
    ).resolves.toMatchObject({ state: 'upcoming' });
    await expect(
      client.promotions.create({
        code: 'ONEDAY',
        kind: 'percent',
        percent: 5,
        validFrom: daysFromNow(1),
        validUntil: daysFromNow(1),
      }),
    ).resolves.toMatchObject({ state: 'upcoming' });
    await expect(client.promotions.get({ id: crypto.randomUUID() })).rejects.toThrow(
      'No such promo code',
    );
  });

  it('takes a code on its first and last day and at its minimum, after the booking discount', async () => {
    const { client, departure } = await shop();
    const today = daysFromNow(0);

    const make = (code: string, terms: Record<string, unknown>) =>
      client.promotions.create({ code, kind: 'percent', percent: 10, ...terms });

    await make('STARTS', { validFrom: today });
    await make('BEGAN', { validFrom: daysFromNow(-3) });
    await make('ENDS', { validUntil: today });
    await make('RUNS', { validUntil: daysFromNow(3) });
    await make('EXACT', { minSubtotal: 2_000_000, currency: 'MNT' });

    for (const code of ['STARTS', 'BEGAN', 'ENDS', 'RUNS', 'EXACT']) {
      await expect(
        client.bookings.create({
          departureId: departure.id,
          promoCode: code,
          ...contact,
          passengers: people(2),
        }),
      ).resolves.toMatchObject({ totalAmount: 1_800_000 });
    }

    await make('SOON', { validFrom: daysFromNow(2) });
    await make('GONE', { validUntil: daysFromNow(-2) });
    await make('LEAST', { minSubtotal: 1_900_000, currency: 'MNT' });

    const book = (promoCode?: string) =>
      client.bookings.create({
        departureId: departure.id,
        promoCode,
        ...contact,
        passengers: people(2),
      });

    await expect(book('SOON')).rejects.toMatchObject({
      data: { params: { date: daysFromNow(2) } },
    });
    await expect(book('GONE')).rejects.toMatchObject({
      data: { params: { date: daysFromNow(-2) } },
    });

    const booking = await book();

    await client.bookings.update({ id: booking.id, discount: 200_000 });
    await expect(
      client.bookings.update({ id: booking.id, promoCode: 'LEAST' }),
    ).rejects.toMatchObject({
      data: {
        reason: 'This promo code needs a booking of at least {{amount}}',
        params: { amount: 1_900_000 },
      },
    });
  });
});

describe('promo code list and changes', () => {
  it('lists newest first a page at a time, and filters on each field', async () => {
    const { client, departure } = await shop();

    await client.promotions.create({
      code: 'FIRST',
      name: 'Early bird',
      kind: 'percent',
      percent: 5,
    });
    await client.promotions.create({
      code: 'SECOND',
      name: 'Summer',
      kind: 'amount',
      amount: 100_000,
      currency: 'MNT',
      validFrom: daysFromNow(-10),
      validUntil: daysFromNow(10),
    });
    await client.bookings.create({
      departureId: departure.id,
      promoCode: 'SECOND',
      ...contact,
      passengers: people(1),
    });

    const first = await client.promotions.list({ limit: 1 });

    expect(first.items.map((row) => row.code)).toEqual(['SECOND']);
    expect(first.nextCursor).not.toBeNull();
    expect(
      (await client.promotions.list({ limit: 1, cursor: first.nextCursor ?? '' })).items.map(
        (row) => row.code,
      ),
    ).toEqual(['FIRST']);

    const codes = async (filter: string) =>
      (await client.promotions.list({ filter })).items.map((row) => row.code);

    expect(await codes(where('subject.code', 'FIR', 'contains'))).toEqual(['FIRST']);
    expect(await codes(where('subject.name', 'summ', 'contains'))).toEqual(['SECOND']);
    expect(await codes(where('subject.kind', 'amount'))).toEqual(['SECOND']);
    expect(await codes(where('subject.validFrom', daysFromNow(-20), 'gt'))).toEqual(['SECOND']);
    expect(await codes(where('subject.validUntil', daysFromNow(20), 'lt'))).toEqual(['SECOND']);
    expect(await codes(where('subject.uses', 0, 'gt'))).toEqual(['SECOND']);
    expect(await codes(where('subject.createdAt', '2000-01-01', 'gt'))).toEqual([
      'SECOND',
      'FIRST',
    ]);
    expect(await codes(where('subject.createdBy', 'me'))).toEqual(['SECOND', 'FIRST']);
  });

  it('audits a change only when the terms change, and keeps a used code’s kind', async () => {
    const { org, client, departure } = await shop();
    const code = await client.promotions.create({ code: 'AUDIT', kind: 'percent', percent: 5 });

    expect(await auditEntriesOf(org, 'tms.promotion.created')).toMatchObject([
      { target_type: 'promotion', target_id: code.id, target_label: 'AUDIT' },
    ]);

    await client.promotions.update({ id: code.id, percent: 5 });
    expect(await auditEntriesOf(org, 'tms.promotion.updated')).toEqual([]);

    await client.promotions.update({ id: code.id, percent: 15 });
    expect(await auditEntriesOf(org, 'tms.promotion.updated')).toMatchObject([
      {
        target_type: 'promotion',
        target_id: code.id,
        changes: { before: { percent: 5 }, after: { percent: 15 } },
      },
    ]);

    await client.bookings.create({
      departureId: departure.id,
      promoCode: 'AUDIT',
      ...contact,
      passengers: people(1),
    });
    await expect(
      client.promotions.update({ id: code.id, kind: 'amount', amount: 1000, currency: 'MNT' }),
    ).rejects.toThrow('A used promo code keeps its code and kind');
  });
});
