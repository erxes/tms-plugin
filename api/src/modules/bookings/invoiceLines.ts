import type { PriceSnapshot } from '#/db/schema/bookings.ts';

const LINE_NAME_MAX = 200;

const named = (name: string, number: string) =>
  `${name.slice(0, LINE_NAME_MAX - number.length - 3)} · ${number}`;

/** Splits `amount` over the weights in proportion; the last part takes what rounding leaves. */
const split = (amount: number, weights: number[]) => {
  const whole = weights.reduce((total, weight) => total + weight, 0);
  let left = amount;

  return weights.map((weight, index) => {
    if (index === weights.length - 1) return left;

    const part = whole ? Math.round((amount * weight) / whole) : 0;

    left -= part;

    return part;
  });
};

/**
 * Core invoice lines for a payment of `amount` on a booking: the tour and each
 * add-on on a line of its own, sharing the payment in proportion to their
 * price, so a deposit reads the same way the full price does. Every line
 * carries the tour's core product, so the merchant's eBarimt tax rule for the
 * tour applies to its extras too. Without a product, core makes one line.
 */
export const linesOf = (
  tour: { name: string; productId: string | null } | undefined,
  booking: { number: string; price: PriceSnapshot },
  amount: number,
) => {
  if (!tour?.productId) return undefined;

  const { productId } = tour;
  const extras = booking.price.lines.filter((line) => line.addonId && line.amount > 0);
  const extrasAmount = extras.reduce((total, line) => total + line.amount, 0);

  const parts = [
    { name: tour.name, weight: Math.max(booking.price.subtotal - extrasAmount, 0) },
    ...extras.map((line) => ({ name: line.label, weight: line.amount })),
  ].filter((part, index) => index === 0 || part.weight > 0);

  const shares = split(
    amount,
    parts.map((part) => part.weight),
  );

  return parts
    .map((part, index) => ({
      productId,
      name: named(part.name, booking.number),
      quantity: 1,
      unitPrice: shares[index] ?? 0,
    }))
    .filter((line, index) => index === 0 || line.unitPrice > 0);
};
