import type { Outputs, Tour } from '~/lib/api.ts';
import { day, label, money } from '~/lib/format.ts';

export type Rule = Outputs['prices']['get'];

/** A departure-level rule's departure, as `TB-0412 · 12 Jun`. */
export const departureOf = (rule: Rule) =>
  rule.departureCode && rule.departureStartDate
    ? `${rule.departureCode} · ${day(rule.departureStartDate)}`
    : '';

/** A per-group tour's rule prices the whole group; it is stored as an adult rule. */
export const pricedFor = (tour: Tour, rule: Rule) =>
  label(tour.pricingMode === 'per_group' ? 'group' : rule.passengerType);

/** `Adult · MNT 1,200,000.00`. */
export const priceName = (tour: Tour, rule: Rule) =>
  `${pricedFor(tour, rule)} · ${money(rule.amount, tour.currency)}`;

export const hasLimits = (rule: Rule) =>
  Boolean(
    rule.departureId ||
    rule.validFrom ||
    rule.validUntil ||
    rule.channelId ||
    rule.minPassengers > 1,
  );
