import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { ilike } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';

const TRIES = 20;

const stemOf = (name: string) =>
  (name.normalize('NFKD').match(/[\p{L}\p{N}]+/gu)?.[0] ?? 'TOUR').toUpperCase().slice(0, 12);

const freeTourCode = (orgId: string, name: string, days: number, refused: ReadonlySet<string>) =>
  withOrg(orgId, async (tx) => {
    const prefix = `${stemOf(name)}${days}`;

    const rows = await tx
      .select({ code: tours.code })
      .from(tours)
      .where(ilike(tours.code, `${escapeLike(prefix)}%`));

    const taken = new Set([...rows.map((row) => row.code.toUpperCase()), ...refused]);
    const codeOf = (n: number) => (n === 1 ? prefix : `${prefix}-${n}`);
    let n = 1;

    while (taken.has(codeOf(n))) n += 1;

    return codeOf(n);
  });

export const withTourCode = <T>(
  orgId: string,
  tour: { code?: string; name: string; days: number },
  save: (code: string) => Promise<T>,
): Promise<T> => {
  if (tour.code !== undefined) return save(tour.code);

  const attempt = async (refused: ReadonlySet<string>): Promise<T> => {
    const code = await freeTourCode(orgId, tour.name, tour.days, refused);

    return save(code).catch((error: unknown) => {
      if (!(error instanceof ORPCError) || error.code !== 'CONFLICT' || refused.size >= TRIES) {
        throw error;
      }

      return attempt(new Set([...refused, code]));
    });
  };

  return attempt(new Set());
};
