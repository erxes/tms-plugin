import { and, eq, isNull, or } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { PASSENGER_TYPES, type PRICING_MODES, tours } from '#/db/schema/catalog.ts';
import { priceRules } from '#/db/schema/pricing.ts';
import type { RoomPreference } from '#/db/schema/bookings.ts';
import type { PriceSnapshot } from '#/db/schema/price.ts';
import { conflict } from '../shared.ts';

type PassengerType = (typeof PASSENGER_TYPES)[number];

type Rule = typeof priceRules.$inferSelect;

type PricingMode = (typeof PRICING_MODES)[number];

export interface QuoteRequest {
  departureId: string;
  channelId: string | null;
  /** The departure's first day: rules apply by it. */
  startDate: string;
  passengers: { passengerType: PassengerType; roomType: RoomPreference }[];
  discount: number;
  commissionPercent: number;
  /** A promo code's terms, priced again with the lines. */
  promotion?: PriceSnapshot['promotion'];
}

type Promotion = NonNullable<PriceSnapshot['promotion']>;

/** What a promo code takes off `left`, the subtotal after the discount. */
export const promotionOn = (terms: Promotion, left: number): Promotion => ({
  ...terms,
  amount:
    terms.percent === null
      ? Math.min(terms.faceAmount ?? 0, left)
      : Math.round((left * terms.percent) / 100),
});

/**
 * A price from its lines: the discount comes off the subtotal of every line, add-ons too, then
 * the promo code off what is left, and commission is on the rest. It keeps the tour's pricing mode.
 */
export const totalsOf = (
  lines: PriceSnapshot['lines'],
  {
    discount,
    commissionPercent,
    pricingMode,
    promotion,
  }: Pick<QuoteRequest, 'discount' | 'commissionPercent'> &
    Pick<PriceSnapshot, 'pricingMode' | 'promotion'>,
): PriceSnapshot => {
  const subtotal = lines.reduce((total, line) => total + line.amount, 0);

  if (discount > subtotal) throw conflict('The discount is more than the price');

  const promoted = promotion && promotionOn(promotion, subtotal - discount);
  const total = subtotal - discount - (promoted?.amount ?? 0);

  return {
    pricingMode,
    lines,
    subtotal,
    discount,
    ...(promoted && { promotion: promoted }),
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

type Lines = PriceSnapshot['lines'];

/** Single rooms asked for add the rule's supplement for each passenger in one. */
const singlesLine = (
  rule: Rule,
  passengers: QuoteRequest['passengers'],
  passengerType: string,
): Lines => {
  // Only a single room asked for pays: an unplanned single is staff's to charge or waive.
  const singles = passengers.filter((passenger) => passenger.roomType === 'single').length;

  return singles && rule.singleSupplement
    ? [
        {
          label: 'Single supplement',
          passengerType,
          quantity: singles,
          unitPrice: rule.singleSupplement,
          amount: rule.singleSupplement * singles,
          ruleId: rule.id,
        },
      ]
    : [];
};

/**
 * One price for the whole group: the rule for the largest group size it reaches. A group rule is
 * stored as an adult rule and counts every passenger, whatever their type.
 */
const groupLines = (rules: Rule[], request: QuoteRequest): Lines => {
  const rule = ruleFor(rules, request, 'adult');

  if (!rule) throw conflict('No group price applies to this departure');

  return [
    {
      label: rule.label || 'Group',
      passengerType: 'group',
      quantity: 1,
      unitPrice: rule.amount,
      amount: rule.amount,
      ruleId: rule.id,
    },
    ...singlesLine(rule, request.passengers, 'group'),
  ];
};

/**
 * A tour priced on request has no price list: each enquiry gets its own quote. Until quotes for
 * enquiries exist, booking it here is refused with a code a caller can act on.
 */
const onRequest = () =>
  conflict(
    'This tour is priced on request: ask for a quote',
    {},
    { pricingMode: 'on_request', code: 'PRICE_ON_REQUEST' },
  );

/** A line per passenger type, each at its own rule's price. */
const personLines = (rules: Rule[], request: QuoteRequest): Lines => {
  const lines: Lines = [];

  for (const type of PASSENGER_TYPES) {
    const group = request.passengers.filter((passenger) => passenger.passengerType === type);

    if (!group.length) continue;

    const rule = ruleFor(rules, request, type);

    if (!rule) throw conflict('No {{type}} price applies to this departure', { type });

    lines.push(
      {
        label: rule.label || `${type[0]?.toUpperCase()}${type.slice(1)}`,
        passengerType: type,
        quantity: group.length,
        unitPrice: rule.amount,
        amount: rule.amount * group.length,
        ruleId: rule.id,
      },
      ...singlesLine(rule, group, type),
    );
  }

  return lines;
};

/**
 * Prices a group from the tour's rules, as the tour's pricing mode says. Pricing never looks at
 * cost; the result is kept on the booking as it was, so later price changes don't touch it.
 */
export const priceOf = (
  rules: Rule[],
  request: QuoteRequest,
  pricingMode: PricingMode = 'per_person',
): PriceSnapshot => {
  if (pricingMode === 'on_request') throw onRequest();

  const lines =
    pricingMode === 'per_group' ? groupLines(rules, request) : personLines(rules, request);

  return totalsOf(lines, { ...request, pricingMode });
};

/** Prices from the rules stored for the tour and this departure, in the tour's pricing mode. */
export const quote = async (tx: Tx, tourId: string, request: QuoteRequest) => {
  const [tour] = await tx
    .select({ pricingMode: tours.pricingMode })
    .from(tours)
    .where(eq(tours.id, tourId));

  if (tour?.pricingMode === 'on_request') throw onRequest();

  const rules = await tx
    .select()
    .from(priceRules)
    .where(
      and(
        eq(priceRules.tourId, tourId),
        or(isNull(priceRules.departureId), eq(priceRules.departureId, request.departureId)),
      ),
    );

  return priceOf(rules, request, tour?.pricingMode);
};
