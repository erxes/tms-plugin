import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ilike } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';

const stemOf = (name: string) =>
  (name.normalize('NFKD').match(/[\p{L}\p{N}]+/gu)?.[0] ?? 'TOUR').toUpperCase().slice(0, 12);

export const freeTourCode = (orgId: string, name: string, days: number) =>
  withOrg(orgId, async (tx) => {
    const prefix = `${stemOf(name)}${days}`;

    const rows = await tx
      .select({ code: tours.code })
      .from(tours)
      .where(ilike(tours.code, `${escapeLike(prefix)}%`));

    const taken = new Set(rows.map((row) => row.code.toUpperCase()));
    const codeOf = (n: number) => (n === 1 ? prefix : `${prefix}-${n}`);
    let n = 1;

    while (taken.has(codeOf(n))) n += 1;

    return codeOf(n);
  });
