import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ilike } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { departures } from '#/db/schema/catalog.ts';

/** `TOUR-20260714`, then `TOUR-20260714-2` for a second departure that day. */
export const nextCode = async (tx: Tx, prefix: string) => {
  const rows = await tx
    .select({ code: departures.code })
    .from(departures)
    .where(ilike(departures.code, `${escapeLike(prefix)}%`));

  const taken = new Set(rows.map((row) => row.code.toLowerCase()));
  let suffix = 1;
  const codeOf = (n: number) => (n === 1 ? prefix : `${prefix}-${n}`);

  while (taken.has(codeOf(suffix).toLowerCase())) suffix += 1;

  return codeOf(suffix).toUpperCase();
};
