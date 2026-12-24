import type { PluginMember } from '@erxes/plugin-sdk';
import { escapeLike, FilterParam } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { type AnyColumn, asc, desc, ilike, or, type SQL, sql, type Table } from 'drizzle-orm';
import { z } from 'zod';
import { dayIn } from '#/lib/days.ts';
import { logger } from '#/logger.ts';

export const Id = z.string().trim().min(1).max(100);

/** Records a bulk action touches, each once and in a fixed order so two runs can't deadlock. */
export const Ids = z
  .array(Id)
  .min(1)
  .max(100)
  .transform((ids) => [...new Set(ids)].toSorted());

export const Name = z.string().trim().min(1).max(200);
export const Text = z.string().trim().max(5000);
export const Short = z.string().trim().max(200);
export const Tags = z.array(z.string().trim().min(1).max(100)).max(50);

/** A language code such as `zh`, `de` or `pt-br`. */
export const Language = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/u, 'a language code such as zh or de');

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

/** A birth date: no later than today, wherever on earth the day is furthest on. */
export const BirthDate = Day.refine((day) => day <= dayIn('Etc/GMT-14'), 'a day up to today');

/** A phone number as a traveller types it, kept as its digits and a leading `+`. */
export const Phone = z
  .string()
  .trim()
  .max(40)
  .regex(/^\+?[0-9() .-]+$/)
  .transform((phone) => phone.replace(/[() .-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{6,15}$/));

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

/** A deposit as a percent of the total (0 to 100) or a fixed amount per passenger (minor units). */
export const PaymentTerms = z
  .object({
    depositKind: z.enum(['percent', 'per_passenger']),
    deposit: Money,
    balanceDaysBefore: z.int().min(0).max(365),
    installments: z.int().min(0).max(24),
  })
  .refine((terms) => terms.depositKind !== 'percent' || terms.deposit <= 100, {
    message: 'A deposit percent is at most 100',
    path: ['deposit'],
  });

export const Page = z.object({
  cursor: z.string().optional(),
  limit: z.int().min(1).max(200).default(50),
});

type Value = string | number | Reason[];

/**
 * A sentence the UI shows in its language: `reason` is the English text with `{{name}}` slots,
 * `params` their values. A list of reasons fills one slot, `status` and `type` hold a code
 * (`in_progress`) that the UI names, and `due` is an amount in minor units of `currency`.
 */
export interface Reason {
  reason: string;
  params: Record<string, Value>;
}

/** A reason as an API output returns it: its slots hold text and numbers. */
export const Notice = z.object({
  reason: z.string(),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
});

const CODES = new Set(['status', 'type']);

export const say = (reason: string, params: Reason['params'] = {}): Reason => ({ reason, params });

/** The reason in English, as the error message scripts read. A nested list joins with commas. */
export const english = ({ reason, params }: Reason, depth = 0): string =>
  reason.replaceAll(/\{\{(\w+)\}\}/g, (_slot, name: string) => {
    const value = params[name] ?? '';

    if (Array.isArray(value)) {
      return value.map((item) => english(item, depth + 1)).join(depth ? ', ' : '; ');
    }

    return CODES.has(name) ? String(value).replaceAll('_', ' ') : String(value);
  });

/** An error whose message is the reason in English, and whose data carries the reason. */
export const refuse = (
  code: 'BAD_REQUEST' | 'CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND' | 'SERVICE_UNAVAILABLE',
  reason: string,
  params: Reason['params'] = {},
  { data = {}, cause }: { data?: Record<string, unknown>; cause?: unknown } = {},
) =>
  new ORPCError(code, {
    message: english({ reason, params }),
    data: { ...data, reason, params },
    cause,
  });

export const assertMay = (member: PluginMember, action: string, sent: boolean, what: string) => {
  if (sent && !member.can(action)) {
    throw refuse('FORBIDDEN', 'You need the {{action}} permission to set {{what}}', {
      action,
      what: [say(what)],
    });
  }
};

/** The row, or NOT_FOUND with `reason`. */
export const found = <T>(row: T | undefined, reason: string): T => {
  if (row === undefined) throw refuse('NOT_FOUND', reason);

  return row;
};

/** CONFLICT with a reason the UI shows; `data` adds facts a script can act on. */
export const conflict = (
  reason: string,
  params: Reason['params'] = {},
  data: Record<string, unknown> = {},
) => refuse('CONFLICT', reason, params, { data });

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

export const Direction = z.enum(['asc', 'desc']);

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
  columns: Record<K, AnyColumn | SQL>,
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

/** For a link job's `.catch()`: a record core refuses (a 4xx) is logged and skipped; anything else throws. */
export const skipRefused = (facts: Record<string, unknown>) => (error: unknown) => {
  if (error instanceof ORPCError && error.status >= 400 && error.status < 500) {
    logger.warn({ ...facts, err: error }, 'not linked to core: core refused it');

    return 0;
  }

  throw error;
};
