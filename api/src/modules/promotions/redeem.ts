import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { type PriceSnapshot } from '#/db/schema/price.ts';
import { promotions } from '#/db/schema/promotions.ts';
import { totalsOf } from '../pricing/quote.ts';
import { conflict } from '../shared.ts';
import { countUses, type PromotionRow, todayOf } from './model.ts';

/** The booking a code is weighed for: `id` is null while it is being made. */
export interface Redeeming {
  id: string | null;
  tourId: string;
  channelId: string | null;
  customerId: string | null;
  currency: string;
  /** What the booking comes to before the code: its subtotal less the discount. */
  left: number;
}

const assertFits = (promotion: PromotionRow, booking: Redeeming, today: string) => {
  if (!promotion.active) throw conflict('This promo code is switched off');

  if (promotion.validFrom && promotion.validFrom > today) {
    throw conflict('This promo code starts on {{date}}', { date: promotion.validFrom });
  }

  if (promotion.validUntil && promotion.validUntil < today) {
    throw conflict('This promo code ended on {{date}}', { date: promotion.validUntil });
  }

  if (promotion.tourId && promotion.tourId !== booking.tourId) {
    throw conflict('This promo code is not for this tour');
  }

  if (promotion.currency && promotion.currency !== booking.currency) {
    throw conflict('This promo code is for bookings in {{currency}}', {
      currency: promotion.currency,
    });
  }

  if (promotion.minSubtotal !== null && booking.left < promotion.minSubtotal) {
    throw conflict('This promo code needs a booking of at least {{amount}}', {
      amount: promotion.minSubtotal,
      currency: booking.currency,
    });
  }
};

const assertUses = async (tx: Tx, promotion: PromotionRow, booking: Redeeming) => {
  if (
    promotion.usageLimit !== null &&
    (await countUses(tx, promotion.id, booking.id)) >= promotion.usageLimit
  ) {
    throw conflict('This promo code has been used up');
  }

  if (
    promotion.perCustomerLimit !== null &&
    booking.customerId &&
    (await countUses(tx, promotion.id, booking.id, eq(bookings.customerId, booking.customerId))) >=
      promotion.perCustomerLimit
  ) {
    throw conflict('This traveller has used this promo code as often as it allows');
  }
};

/**
 * The terms a code gives the booking (its amount is priced with the lines), once it is checked: on, in its dates, for the tour, in the
 * booking's currency, over its minimum and under its limits. The code is locked until the
 * transaction ends, so two bookings can't take its last use.
 */
const termsFor = async (
  tx: Tx,
  code: string,
  booking: Redeeming,
): Promise<NonNullable<PriceSnapshot['promotion']>> => {
  const [promotion] = await tx
    .select()
    .from(promotions)
    .where(eq(promotions.code, code))
    .for('update');

  if (!promotion || (promotion.channelId && promotion.channelId !== booking.channelId)) {
    throw conflict('No promo code {{code}}', { code });
  }

  assertFits(promotion, booking, await todayOf(tx));
  await assertUses(tx, promotion, booking);

  return {
    promotionId: promotion.id,
    code: promotion.code,
    percent: promotion.percent,
    faceAmount: promotion.amount,
    amount: 0,
  };
};

/**
 * The price with `code`'s terms, or with none when `code` is null. Commission, the schedule and
 * the total follow from it as from any other price.
 */
export const withPromotion = async (
  tx: Tx,
  code: string | null,
  booking: Omit<Redeeming, 'left'>,
  price: PriceSnapshot,
) => {
  const { promotion: _old, ...rest } = price;

  return totalsOf(rest.lines, {
    ...rest,
    promotion: code
      ? await termsFor(tx, code, { ...booking, left: price.subtotal - price.discount })
      : undefined,
  });
};
