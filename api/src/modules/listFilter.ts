import { ConditionGroup, type ConditionRule, RelativeAmount } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import {
  type AnyColumn,
  and,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  notIlike,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { escapeLike, Short } from './shared.ts';

type Expr = AnyColumn | SQL;

type ListField = {
  type: 'text' | 'number' | 'date' | 'day' | 'boolean' | 'select' | 'member';
  on: Expr;
};

export type ListFields = Record<`subject.${string}`, ListField>;

const MAX_DEPTH = 3;

const invalid = (message: string) => new ORPCError('INVALID_FILTER', { status: 400, message });

const FilterText = z
  .string()
  .max(20_000)
  .transform((text, context) => {
    try {
      const parsed: unknown = JSON.parse(text);

      return parsed;
    } catch {
      context.addIssue({ code: 'custom', message: 'filter is not JSON' });

      return z.NEVER;
    }
  })
  .pipe(ConditionGroup);

export const ListQuery = {
  filter: FilterText.optional(),
  search: Short.optional(),
};

export const searchSql = (term: string | undefined, ...on: Expr[]) =>
  term ? or(...on.map((expr) => ilike(expr, `%${escapeLike(term)}%`))) : undefined;

const Values = z.array(z.string().min(1).max(200)).min(1).max(500);
const Text = z.string().min(1).max(200);

const refuse = (list: string, rule: ConditionRule): never => {
  throw invalid(`${list} can't be filtered by ${rule.path} ${rule.op}`);
};

const picked = (list: string, rule: ConditionRule) => {
  const values = Values.safeParse(
    rule.op === 'in' || rule.op === 'not_in' ? rule.value : [rule.value],
  );

  return values.success ? values.data : refuse(list, rule);
};

const pickSql = (list: string, on: SQL, rule: ConditionRule, values: string[]) => {
  if (rule.op === 'in' || rule.op === 'eq') return inArray(on, values);

  if (rule.op === 'not_in' || rule.op === 'neq') return or(isNull(on), not(inArray(on, values)));

  return refuse(list, rule);
};

const textSql = (list: string, on: SQL, rule: ConditionRule) => {
  if (rule.op === 'exists') return sql`coalesce(${on}, '') <> ''`;

  if (rule.op === 'not_exists') return sql`coalesce(${on}, '') = ''`;

  const value = Text.safeParse(rule.value);

  if (!value.success) return refuse(list, rule);

  const like = escapeLike(value.data);

  if (rule.op === 'contains') return ilike(on, `%${like}%`);

  if (rule.op === 'not_contains') return or(isNull(on), notIlike(on, `%${like}%`));

  if (rule.op === 'starts_with') return ilike(on, `${like}%`);

  if (rule.op === 'eq') return ilike(on, like);

  return refuse(list, rule);
};

const NUMBER_OPS = { eq, neq: ne, gt, gte, lt, lte };
const NumberOp = z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte']);

const numberSql = (list: string, on: SQL, rule: ConditionRule) => {
  if (rule.op === 'exists') return isNotNull(on);

  if (rule.op === 'not_exists') return isNull(on);

  const value = z.number().safeParse(rule.value);
  const op = NumberOp.safeParse(rule.op);

  return value.success && op.success ? NUMBER_OPS[op.data](on, value.data) : refuse(list, rule);
};

const interval = ({ amount, unit }: RelativeAmount) =>
  unit === 'months'
    ? sql`make_interval(months => ${amount}::int)`
    : unit === 'weeks'
      ? sql`make_interval(weeks => ${amount}::int)`
      : sql`make_interval(days => ${amount}::int)`;

const dateSql = (list: string, on: SQL, rule: ConditionRule, day: boolean) => {
  if (rule.op === 'exists') return isNotNull(on);

  if (rule.op === 'not_exists') return isNull(on);

  const amount = RelativeAmount.safeParse(rule.value);

  if (!amount.success) return refuse(list, rule);

  const now = day ? sql`current_date` : sql`now()`;
  const span = interval(amount.data);

  if (rule.op === 'within_last') return and(lte(on, now), gte(on, sql`${now} - ${span}`));

  if (rule.op === 'more_than_ago') return lt(on, sql`${now} - ${span}`);

  if (rule.op === 'within_next') return and(gte(on, now), lte(on, sql`${now} + ${span}`));

  return refuse(list, rule);
};

const booleanSql = (list: string, on: SQL, rule: ConditionRule) => {
  const value = z.boolean().safeParse(rule.value);

  if (!value.success || (rule.op !== 'eq' && rule.op !== 'neq')) return refuse(list, rule);

  return eq(on, rule.op === 'eq' ? value.data : !value.data);
};

const ruleSql = (list: string, fields: ListFields, rule: ConditionRule, member: PluginMember) => {
  const field = new Map(Object.entries(fields)).get(rule.path);

  if (!field) throw invalid(`${list} can't be filtered by ${rule.path}`);

  const on = sql`${field.on}`;

  switch (field.type) {
    case 'text':
      return textSql(list, on, rule);
    case 'number':
      return numberSql(list, on, rule);
    case 'date':
    case 'day':
      return dateSql(list, on, rule, field.type === 'day');
    case 'boolean':
      return booleanSql(list, on, rule);
    case 'select':
      return pickSql(list, on, rule, picked(list, rule));
    case 'member':
      return pickSql(
        list,
        on,
        rule,
        picked(list, rule).map((id) => (id === 'me' ? member.userId : id)),
      );
  }
};

const groupSql = (
  list: string,
  fields: ListFields,
  group: ConditionGroup,
  member: PluginMember,
  depth: number,
): SQL | undefined => {
  if (depth > MAX_DEPTH) throw invalid(`A filter nests at most ${MAX_DEPTH} groups`);

  const parts = group.rules.map((part) =>
    'rules' in part
      ? groupSql(list, fields, part, member, depth + 1)
      : ruleSql(list, fields, part, member),
  );

  return group.match === 'any' ? or(...parts) : and(...parts);
};

export const filterSql = (
  list: string,
  fields: ListFields,
  group: ConditionGroup | undefined,
  member: PluginMember,
) => (group ? groupSql(list, fields, group, member, 1) : undefined);
