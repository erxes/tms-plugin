import type { PluginMember } from '@erxes/plugin-sdk';
import { escapeLike, FilterParam } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { type AnyColumn, asc, desc, ilike, or, type SQL, sql, type Table } from 'drizzle-orm';
import { z } from 'zod';
import { logger } from '#/logger.ts';

export const Id = z.string().trim().min(1).max(100);
export const Name = z.string().trim().min(1).max(200);
export const Text = z.string().trim().max(5000);
export const Short = z.string().trim().max(200);
export const Tags = z.array(z.string().trim().min(1).max(100)).max(50);

/** In the currency's smallest unit. */
export const Money = z.int().min(0).max(1_000_000_000_00);

export const Percent = z
  .number()
  .min(0)
  .max(100)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-9, 'at most 2 decimals');

export const CURRENCIES = Intl.supportedValuesOf('currency');

export const Currency = z
  .string()
  .trim()
  .regex(/^[A-Z]{3}$/, 'an ISO 4217 code such as MNT or USD')
  .refine((code) => CURRENCIES.includes(code), 'an ISO 4217 code such as MNT or USD');

export const digitsOf = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

/** A calendar day, `2026-07-14`. */
export const Day = z.iso.date();

/** A time of day, `08:30`. */
export const TimeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');

export const Quantity = z
  .number()
  .positive()
  .max(1_000_000)
  .refine((value) => Number.isInteger(Math.round(value * 1000)), 'at most 3 decimals');

export const CancellationPolicy = z
  .array(
    z.object({
      daysBefore: z.int().min(0).max(3650),
      refundPercent: z.int().min(0).max(100),
    }),
  )
  .max(20)
  .transform((tiers) => tiers.toSorted((a, b) => b.daysBefore - a.daysBefore));

export const Page = z.object({
  cursor: z.string().optional(),
  limit: z.int().min(1).max(200).default(50),
});

export const assertMay = (member: PluginMember, action: string, sent: boolean, what: string) => {
  if (sent && !member.can(action)) {
    throw new ORPCError('FORBIDDEN', {
      message: `You need the ${action} permission to set ${what}`,
    });
  }
};

/** The row, or NOT_FOUND with `message`. */
export const found = <T>(row: T | undefined, message: string): T => {
  if (row === undefined) throw new ORPCError('NOT_FOUND', { message });

  return row;
};

/** CONFLICT with a message the UI shows. */
export const conflict = (message: string, data?: Record<string, unknown>) =>
  new ORPCError('CONFLICT', { message, data });

export const keyset = (
  from: Table,
  id: AnyColumn,
  keys: (AnyColumn | SQL)[],
  order: 'asc' | 'desc',
  cursor: string | undefined,
) => {
  const row = sql.join([...keys, id], sql`, `);

  return {
    after: cursor
      ? sql`(${row}) ${sql.raw(order === 'asc' ? '>' : '<')} (select ${row} from ${from} where ${id} = ${cursor})`
      : undefined,
    orderBy: [...keys, id].map((key) => (order === 'asc' ? asc(key) : desc(key))),
  };
};

const Direction = z.enum(['asc', 'desc']);

export const listQuery = <const K extends readonly [string, ...string[]]>(sortable: K) => ({
  filter: FilterParam.optional(),
  search: Short.optional(),
  sort: z.object({ by: z.enum(sortable), direction: Direction }).optional(),
});

export const searchSql = (term: string | undefined, ...on: (AnyColumn | SQL)[]) =>
  term ? or(...on.map((expr) => ilike(expr, `%${escapeLike(term)}%`))) : undefined;

export const sortedKeyset = <K extends string>(
  from: Table,
  id: AnyColumn,
  columns: Record<K, AnyColumn>,
  sort: { by: K; direction: z.infer<typeof Direction> } | undefined,
  fallback: { keys: (AnyColumn | SQL)[]; order: z.infer<typeof Direction> },
  cursor: string | undefined,
) =>
  sort
    ? keyset(from, id, [columns[sort.by]], sort.direction, cursor)
    : keyset(from, id, fallback.keys, fallback.order, cursor);

/** A keyset page of rows newest first: `nextCursor` is the id to pass for the next page. */
export const pageOf = <T extends { id: string }>(rows: T[], limit: number) => {
  const page = rows.slice(0, limit);

  return { items: page, nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
};

export const skipRefused = (facts: Record<string, unknown>) => (error: unknown) => {
  if (error instanceof ORPCError && (error.code === 'CONFLICT' || error.code === 'BAD_REQUEST')) {
    logger.warn({ ...facts, err: error }, 'not linked to core: core refused it');

    return 0;
  }

  throw error;
};
