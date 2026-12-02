import { and, eq, isNull, or } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { PASSENGER_TYPES, priceRules } from '#/db/schema/catalog.ts';
import type { PriceSnapshot, RoomPreference } from '#/db/schema/bookings.ts';
import { conflict } from '../shared.ts';

type PassengerType = (typeof PASSENGER_TYPES)[number];

type Rule = typeof priceRules.$inferSelect;

export interface QuoteRequest {
  departureId: string;
  channelId: string | null;
  /** The departure's first day: rules apply by it. */
  startDate: string;
  passengers: { passengerType: PassengerType; roomType: RoomPreference }[];
  discount: number;
  commissionPercent: number;
}

/**
 * A price from its lines: the discount comes off the subtotal of every line,
 * add-ons too, and commission is on what is left.
 */
export const totalsOf = (
  lines: PriceSnapshot['lines'],
  { discount, commissionPercent }: Pick<QuoteRequest, 'discount' | 'commissionPercent'>,
): PriceSnapshot => {
  const subtotal = lines.reduce((total, line) => total + line.amount, 0);

  if (discount > subtotal) throw conflict('The discount is more than the price');

  const total = subtotal - discount;

  return {
    lines,
    subtotal,
    discount,
    total,
    commissionPercent,
    commission: Math.round((total * commissionPercent) / 100),
    quotedAt: new Date().toISOString(),
  };
};

const applies = (rule: Rule, request: QuoteRequest, type: PassengerType) =>
  rule.active &&
  rule.passengerType === type &&
  (rule.departureId === null || rule.departureId === request.departureId) &&
  (rule.channelId === null || rule.channelId === request.channelId) &&
  rule.minPassengers <= request.passengers.length &&
  (!rule.validFrom || rule.validFrom <= request.startDate) &&
  (!rule.validUntil || rule.validUntil >= request.startDate);

const dated = (rule: Rule) => rule.validFrom !== null || rule.validUntil !== null;

/** The channel's own rule first, then the departure's, then a seasonal (dated) one, then the highest group minimum reached. */
const ruleFor = (rules: Rule[], request: QuoteRequest, type: PassengerType) =>
  rules
    .filter((rule) => applies(rule, request, type))
    .toSorted(
      (a, b) =>
        Number(b.channelId !== null) - Number(a.channelId !== null) ||
        Number(b.departureId !== null) - Number(a.departureId !== null) ||
        Number(dated(b)) - Number(dated(a)) ||
        b.minPassengers - a.minPassengers,
    )[0];

/**
 * Prices a group from the tour's rules. Pricing never looks at cost; the
 * result is kept on the booking as it was, so later price changes don't
 * touch it.
 */
export const priceOf = (rules: Rule[], request: QuoteRequest): PriceSnapshot => {
  const lines: PriceSnapshot['lines'] = [];

  for (const type of PASSENGER_TYPES) {
    const group = request.passengers.filter((passenger) => passenger.passengerType === type);

    if (!group.length) continue;

    const rule = ruleFor(rules, request, type);

    if (!rule) throw conflict('No {{type}} price applies to this departure', { type });

    lines.push({
      label: rule.label || `${type[0]?.toUpperCase()}${type.slice(1)}`,
      passengerType: type,
      quantity: group.length,
      unitPrice: rule.amount,
      amount: rule.amount * group.length,
      ruleId: rule.id,
    });

    // Only a single room asked for pays: an unplanned single is staff's to charge or waive.
    const singles = group.filter((passenger) => passenger.roomType === 'single').length;

    if (singles && rule.singleSupplement) {
      lines.push({
        label: 'Single supplement',
        passengerType: type,
        quantity: singles,
        unitPrice: rule.singleSupplement,
        amount: rule.singleSupplement * singles,
        ruleId: rule.id,
      });
    }
  }

  return totalsOf(lines, request);
};

/** Prices from the rules stored for the tour and this departure. */
export const quote = async (tx: Tx, tourId: string, request: QuoteRequest) => {
  const rules = await tx
    .select()
    .from(priceRules)
    .where(
      and(
        eq(priceRules.tourId, tourId),
        or(isNull(priceRules.departureId), eq(priceRules.departureId, request.departureId)),
      ),
    );

  return priceOf(rules, request);
};
