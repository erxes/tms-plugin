import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { departures } from '#/db/schema/catalog.ts';
import { priceRules } from '#/db/schema/pricing.ts';
import { conflict } from '../shared.ts';

/** Rules an edit to a tour's own fields must keep. */

export const checkGroup = (minGroupSize: number, maxGroupSize: number | null) => {
  if (maxGroupSize !== null && minGroupSize > maxGroupSize) {
    throw conflict(
      "The smallest group ({{minGroupSize}}) can't be larger than the largest ({{maxGroupSize}})",
      { minGroupSize, maxGroupSize },
    );
  }
};

const priced = async (tx: Tx, id: string) =>
  (
    await tx
      .select({ id: priceRules.id })
      .from(priceRules)
      .where(eq(priceRules.tourId, id))
      .limit(1)
  ).length > 0;

/**
 * Prices and every departure's revenue and costs count in the tour's currency, so it changes
 * only before the tour has a price or a departure. Adding either locks the tour's row (their
 * foreign key), so checking under `for update` sees every one.
 */
export const assertCurrencyFree = async (tx: Tx, id: string) => {
  const [scheduled] = await tx
    .select({ id: departures.id })
    .from(departures)
    .where(eq(departures.tourId, id))
    .limit(1);

  if ((await priced(tx, id)) || scheduled) {
    throw conflict('The currency changes only before the tour has prices or departures');
  }
};

/**
 * A price rule means one passenger per person and the whole group per group, so the pricing mode
 * changes only while the tour has no price rules: its prices are removed first, not reread.
 */
export const assertUnpriced = async (tx: Tx, id: string) => {
  if (await priced(tx, id)) {
    throw conflict("Remove the tour's prices before changing how it is priced");
  }
};
