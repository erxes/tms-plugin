import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { withPromotion } from '../promotions/redeem.ts';
import { conflict, found, refuse } from '../shared.ts';
import { type BookingRow, isOpen, reprice } from './model.ts';

export interface PriceChanges {
  /** Minor units; needs the discount permission. */
  discount?: number;
  /** A promo code to apply, or null to take it off. */
  promoCode?: string | null;
}

/** Which of the changes differ from the booking's price now. */
const priceChangesOf = (booking: BookingRow, { discount, promoCode }: PriceChanges) => [
  ...(discount !== undefined && discount !== booking.price.discount ? ['discount'] : []),
  ...(promoCode !== undefined && promoCode !== (booking.price.promotion?.code ?? null)
    ? ['promoCode']
    : []),
];

/**
 * Prices an unconfirmed booking again with a new discount or promo code. A booking from a
 * quotation keeps its agreed price; a confirmed one keeps its price.
 */
export const changePrice = async (
  tx: Tx,
  member: PluginMember,
  booking: BookingRow,
  changes: PriceChanges,
) => {
  const changed = priceChangesOf(booking, changes);

  if (!changed.length) return changed;

  if (changed.includes('discount') && !member.can(PERMISSIONS.priceOverride)) {
    throw refuse('FORBIDDEN', 'You need the {{action}} permission to give a discount', {
      action: PERMISSIONS.priceOverride,
    });
  }

  if (!isOpen(booking)) throw conflict('A confirmed booking keeps its price');

  if (changed.includes('promoCode') && booking.quotationId) {
    throw conflict('A booking from a quotation keeps its agreed price');
  }

  const discounted = { ...booking.price, discount: changes.discount ?? booking.price.discount };

  const price = changed.includes('promoCode')
    ? await withPromotion(tx, changes.promoCode ?? null, booking, discounted)
    : discounted;

  await tx
    .update(bookings)
    .set({ price, promotionId: price.promotion?.promotionId ?? null })
    .where(eq(bookings.id, booking.id));

  const [departure] = await tx
    .select({ startDate: departures.startDate })
    .from(departures)
    .where(eq(departures.id, booking.departureId));

  await reprice(tx, { ...booking, price }, found(departure, 'No such departure').startDate);

  return changed;
};
