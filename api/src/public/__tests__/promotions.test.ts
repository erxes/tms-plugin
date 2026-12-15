import { describe, expect, it } from 'vite-plus/test';
import { shop, usePortalApi } from './portal.ts';

const { call } = usePortalApi();

const order = (departureId: string, promoCode: string) => ({
  departureId,
  contactName: 'Bat',
  contactEmail: 'bat@example.mn',
  promoCode,
  passengers: [{ firstName: 'Guest 1' }, { firstName: 'Guest 2' }],
});

describe('promo codes on a website', () => {
  it('takes a code a traveller enters off their booking, and refuses one used up', async () => {
    const { client, departure, key } = await shop();

    await client.promotions.create({ code: 'WEB15', kind: 'percent', percent: 15, usageLimit: 1 });

    const made = await call(key, 'POST', '/bookings', order(departure.id, 'web15'));

    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({
      totalAmount: 1_700_000,
      price: { subtotal: 2_000_000, promotion: { code: 'WEB15', amount: 300_000 } },
    });

    const again = await call(key, 'POST', '/bookings', order(departure.id, 'WEB15'));

    expect(again.status).toBe(409);
    expect(again.body.message).toBe('This promo code has been used up');
  });
});
