import { describe, expect, it } from 'vite-plus/test';
import { DecimalQuantity, ExchangeRate, lineCost, marginPercent, withMarkup } from '../money.ts';

const line = (quantity: string, unitCost: number, exchangeRate: string, currency = 'MNT') => ({
  quantity,
  unitCost,
  exchangeRate,
  currency,
  sellingCurrency: 'MNT',
});

describe('exact quotation money', () => {
  it('multiplies quantity, unit cost and rate without floats, rounding half up once', () => {
    expect(lineCost(line('2', 150_000, '1'))).toBe(300_000);
    // 1.5 × 333 = 499.5 → 500
    expect(lineCost(line('1.5', 333, '1'))).toBe(500);
    // $123.45 (12,345 cents) at 3450.5 ₮ per dollar = 42,596,422.5 smallest units → 42,596,423
    expect(lineCost(line('1', 12_345, '3450.5', 'USD'))).toBe(42_596_423);
    // 0.1 + 0.2 style float traps don't apply: 3 × 0.1 of ₮100.00 is exactly ₮30.00
    expect(lineCost(line('0.3', 10_000, '1'))).toBe(3_000);
  });

  it("moves between currencies' smallest units", () => {
    // ¥1,000 (no decimals) at 22.75 ₮ per yen = ₮22,750.00
    expect(lineCost(line('1', 1_000, '22.75', 'JPY'))).toBe(2_275_000);
    // ₮22,750.00 into yen at 0.04395604 = ¥999.99991 → ¥1,000
    expect(
      lineCost({
        quantity: '1',
        unitCost: 2_275_000,
        exchangeRate: '0.04395604',
        currency: 'MNT',
        sellingCurrency: 'JPY',
      }),
    ).toBe(1_000);
  });

  it('adds the markup and works out the margin exactly', () => {
    expect(withMarkup(1_000_000, '12.5')).toBe(1_125_000);
    // 999 × 1.3333 = 1331.9667 → 1332
    expect(withMarkup(999, '33.33')).toBe(1_332);
    expect(withMarkup(0, '50')).toBe(0);
    expect(marginPercent(1_000_000, 1_125_000)).toBe('11.11');
    expect(marginPercent(100, 100)).toBe('0.00');
    expect(marginPercent(0, 0)).toBe('0.00');
  });

  it('takes quantities and rates only as exact decimals', () => {
    expect(DecimalQuantity.safeParse('1.5').success).toBe(true);
    expect(DecimalQuantity.safeParse('1.2345').success).toBe(false);
    expect(DecimalQuantity.safeParse('0').success).toBe(false);
    expect(ExchangeRate.safeParse('3450.12345678').success).toBe(true);
    expect(ExchangeRate.safeParse('3450.123456789').success).toBe(false);
    expect(ExchangeRate.safeParse('1e3').success).toBe(false);
  });
});
