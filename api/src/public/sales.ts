import { ORPCError } from '@orpc/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { type PRICING_MODES, departures } from '#/db/schema/catalog.ts';
import { priceRules } from '#/db/schema/pricing.ts';
import { dayIn } from '#/lib/days.ts';
import { priceOf } from '#/modules/pricing/quote.ts';
import { timezoneOf } from '#/modules/settings/settings.ts';
import { offered } from './onSale.ts';

// What a website shows of a tour's sales: the price it starts from and its next departure, from
// the pricing engine's own rules and the departures on sale, for a page of tours at once.

/**
 * The lowest price the pricing engine gives a group of the tour's minimum size: each traveller's
 * for a per-person tour, the group's for a per-group tour. Never for a tour priced on request.
 */
export const FromPrice = z
  .object({ amount: z.int(), currency: z.string(), per: z.enum(['person', 'group']) })
  .meta({ description: 'In the currency’s smallest unit, as the pricing rules give it' });

const NextDeparture = z.object({
  id: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  availableSeats: z.int(),
  soldOut: z.boolean(),
});

export const Sales = z.object({
  /** Null for a tour priced on request, or one with no price that applies. */
  fromPrice: FromPrice.nullable(),
  /** The soonest departure with seats on sale, else the soonest on sale; null when none is. */
  nextDeparture: NextDeparture.nullable(),
  /** How many departures on sale still have seats. */
  departuresWithSeats: z.int(),
});

type Rule = typeof priceRules.$inferSelect;

interface Priced {
  id: string;
  pricingMode: (typeof PRICING_MODES)[number];
  currency: string;
  minGroupSize: number;
}

/** The engine's price for the tour's smallest group on a departure (or with none, on `day`). */
export const priceFrom = (
  rules: Rule[],
  tour: Priced,
  channelId: string,
  at: { departureId: string | null; startDate: string },
): z.infer<typeof FromPrice> | null => {
  if (tour.pricingMode === 'on_request') return null;

  const passengers = Array.from({ length: Math.max(1, tour.minGroupSize) }, () => ({
    passengerType: 'adult' as const,
    roomType: 'twin' as const,
  }));

  try {
    const price = priceOf(
      rules,
      {
        departureId: at.departureId ?? '',
        channelId,
        startDate: at.startDate,
        passengers,
        discount: 0,
        commissionPercent: 0,
      },
      tour.pricingMode,
    );

    const per = tour.pricingMode === 'per_group' ? 'group' : 'person';

    return {
      amount: per === 'group' ? price.total : (price.lines[0]?.unitPrice ?? price.total),
      currency: tour.currency,
      per,
    };
  } catch (error) {
    // No rule applies: the tour shows no price rather than a wrong one.
    if (error instanceof ORPCError && error.code === 'CONFLICT') return null;

    throw error;
  }
};

/** The active price rules of these tours. */
export const rulesOf = async (tx: Tx, tourIds: string[]) =>
  tourIds.length
    ? tx
        .select()
        .from(priceRules)
        .where(and(inArray(priceRules.tourId, tourIds), eq(priceRules.active, true)))
    : [];

const cheapest = (prices: (z.infer<typeof FromPrice> | null)[]) =>
  prices.reduce<z.infer<typeof FromPrice> | null>(
    (low, price) => (price && (!low || price.amount < low.amount) ? price : low),
    null,
  );

/** Each tour's sales on the channel, by tour id, in two queries for the whole page. */
export const salesOf = async (tx: Tx, channelId: string, tours: Priced[]) => {
  const ids = tours.map((tour) => tour.id);
  const sales = new Map<string, z.infer<typeof Sales>>();

  if (!ids.length) return sales;

  const rules = await rulesOf(tx, ids);
  const upcoming = await offered(tx, channelId, inArray(departures.tourId, ids), 5000);
  const today = dayIn(await timezoneOf(tx));

  for (const tour of tours) {
    const own = rules.filter((rule) => rule.tourId === tour.id);
    const on = upcoming.filter((departure) => departure.tourId === tour.id);
    const open = on.filter((departure) => !departure.soldOut);

    const priced = (open.length ? open : on).map((departure) =>
      priceFrom(own, tour, channelId, {
        departureId: departure.id,
        startDate: departure.startDate,
      }),
    );

    const next = open[0] ?? on[0];

    sales.set(tour.id, {
      fromPrice: on.length
        ? cheapest(priced)
        : priceFrom(own, tour, channelId, { departureId: null, startDate: today }),
      nextDeparture: next
        ? {
            id: next.id,
            startDate: next.startDate,
            endDate: next.endDate,
            availableSeats: next.availableSeats,
            soldOut: next.soldOut,
          }
        : null,
      departuresWithSeats: open.length,
    });
  }

  return sales;
};
