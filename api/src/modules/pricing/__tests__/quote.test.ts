import { describe, expect, it } from 'vite-plus/test';
import { priceOf } from '../quote.ts';

const rule = (fields: Partial<Parameters<typeof priceOf>[0][number]>) => ({
  id: `rule-${fields.amount ?? 0}`,
  orgId: 'org',
  tourId: 'tour',
  departureId: null,
  channelId: null,
  passengerType: 'adult' as const,
  amount: 100,
  singleSupplement: 0,
  minPassengers: 1,
  validFrom: null,
  validUntil: null,
  active: true,
  label: '',
  createdAt: new Date(),
  updatedAt: new Date(),
  ...fields,
});

const request = (passengers: number, startDate = '2026-07-01') => ({
  departureId: 'dep',
  channelId: null,
  startDate,
  passengers: Array.from({ length: passengers }, () => ({
    passengerType: 'adult' as const,
    roomType: 'twin' as const,
  })),
  discount: 0,
  commissionPercent: 0,
});

describe('priceOf', () => {
  it("prefers the departure's own price, then the biggest group tier reached", () => {
    const rules = [
      rule({ amount: 100 }),
      rule({ amount: 80, minPassengers: 4 }),
      rule({ amount: 90, departureId: 'dep' }),
      rule({ amount: 50, departureId: 'other' }),
    ];

    expect(priceOf(rules, request(2)).total).toBe(180);
    expect(priceOf(rules.slice(0, 2), request(4)).total).toBe(320);
  });

  it('applies a price only inside its dates and while active', () => {
    const rules = [
      rule({ amount: 100 }),
      rule({ amount: 70, validFrom: '2026-08-01', validUntil: '2026-08-31' }),
      rule({ amount: 60, active: false }),
    ];

    expect(priceOf(rules, request(1, '2026-08-15')).total).toBe(70);
    expect(priceOf(rules, request(1, '2026-09-01')).total).toBe(100);
  });

  it('takes the discount off and works out the commission on what is left', () => {
    const quote = priceOf([rule({ amount: 1000 })], {
      ...request(2),
      discount: 200,
      commissionPercent: 12.5,
    });

    expect(quote).toMatchObject({ subtotal: 2000, discount: 200, total: 1800, commission: 225 });
  });

  it('refuses a group no price applies to, and a discount above the price', () => {
    expect(() => priceOf([], request(1))).toThrow('No adult price');
    expect(() => priceOf([rule({ amount: 10 })], { ...request(1), discount: 11 })).toThrow(
      'more than the price',
    );
  });
});
