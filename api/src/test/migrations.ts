import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { z } from 'zod';
import { run } from './databases.ts';

const api = resolve(import.meta.dirname, '../..');

/** The journal the API ships. */
export const MIGRATIONS = resolve(api, 'drizzle');

const Journal = z.object({ entries: z.array(z.object({ idx: z.int(), tag: z.string() })) });

/** A journal's migrations with their tags, in order, as drizzle reads and hashes them. */
export const migrationsIn = (folder: string) => {
  const { entries } = Journal.parse(
    JSON.parse(readFileSync(resolve(folder, 'meta/_journal.json'), 'utf8')),
  );

  return readMigrationFiles({ migrationsFolder: folder }).map((migration, index) => ({
    ...migration,
    idx: entries[index]?.idx ?? index,
    tag: entries[index]?.tag ?? String(migration.folderMillis),
  }));
};

type Migration = ReturnType<typeof migrationsIn>[number];

const ledger = `public.__drizzle_migrations_tms`;

/**
 * Applies these migrations and records them as the API's runner does (hash, journal date), as
 * an older release of the plugin would have left a database.
 */
export const replay = async (url: string, migrations: Migration[]) => {
  await run(
    url,
    `create table if not exists ${ledger} (id serial primary key, hash text not null, created_at bigint)`,
  );
  await run(url, `begin;\n${migrations.flatMap((m) => m.sql).join('\n;\n')}\n;\ncommit;`);
  await run(
    url,
    `insert into ${ledger} (hash, created_at) values ${migrations
      .map((m) => `('${m.hash}', ${m.folderMillis})`)
      .join(', ')}`,
  );
};

/** `pnpm db:migrate`, the API's own runner, against this database. */
export const migrate = (url: string) =>
  promisify(execFile)(process.execPath, ['src/migrate.ts'], {
    cwd: api,
    env: { ...process.env, DATA_URL: url, LOG_LEVEL: 'silent' },
  });

/** The recorded migrations: hash and date, oldest first. */
export const recorded = async (url: string) =>
  z
    .array(z.object({ hash: z.string(), created_at: z.string() }))
    .parse((await run(url, `select hash, created_at from ${ledger} order by id`)).rows)
    .map((row) => ({ hash: row.hash, createdAt: Number(row.created_at) }));

// Every object the plugin owns, one line each as `<kind> <table> <definition>`, in an order
// that doesn't depend on the order columns were added.
const SCHEMA = `
with t as (
  select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'tms\\_%' and c.relkind in ('r', 'v', 'm', 'p')
)
select line from (
  select format('relation %s kind=%s rls=%s force=%s acl=%s', c.relname, c.relkind,
    c.relrowsecurity, c.relforcerowsecurity, coalesce(c.relacl::text, '')) as line
  from pg_class c join t on t.oid = c.oid
  union all
  select format('column %s %s %s%s%s', t.relname, a.attname, format_type(a.atttypid, a.atttypmod),
    case when a.attnotnull then ' not null' else '' end,
    coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), ''))
  from pg_attribute a join t on t.oid = a.attrelid
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where a.attnum > 0 and not a.attisdropped
  union all
  select format('constraint %s %s %s', t.relname, k.conname, pg_get_constraintdef(k.oid))
  from pg_constraint k join t on t.oid = k.conrelid
  union all
  select format('index %s %s', t.relname, pg_get_indexdef(i.indexrelid))
  from pg_index i join t on t.oid = i.indrelid
  union all
  select format('trigger %s %s', t.relname, pg_get_triggerdef(g.oid))
  from pg_trigger g join t on t.oid = g.tgrelid where not g.tgisinternal
  union all
  select format('policy %s %s %s %s %s using %s check %s', p.tablename, p.policyname, p.cmd,
    p.permissive, p.roles, coalesce(p.qual, ''), coalesce(p.with_check, ''))
  from pg_policies p where p.schemaname = 'public' and p.tablename like 'tms\\_%'
  union all
  select format('function - %s', pg_get_functiondef(p.oid))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'tms\\_%'
  union all
  select format('view %s %s', v.viewname, v.definition)
  from pg_views v where v.schemaname = 'public' and v.viewname like 'tms\\_%'
) s order by line`;

/** The plugin's schema, one line per object. */
export const schemaOf = async (adminUrl: string) =>
  z
    .array(z.object({ line: z.string() }))
    .parse((await run(adminUrl, SCHEMA)).rows)
    .map((row) => row.line);

const Row = z.record(z.string(), z.unknown());

/** Every row of every plugin table, by table, each row as its JSON, sorted. */
export const rowsOf = async (adminUrl: string) => {
  const { rows } = await run(
    adminUrl,
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname like 'tms\\_%' and c.relkind = 'r' order by 1`,
  );

  const tables = z.array(z.object({ name: z.string() })).parse(rows);

  const read = async (name: string) => {
    const result = await run(adminUrl, `select to_jsonb(t) as row from "${name}" t`);

    return z
      .array(z.object({ row: Row }))
      .parse(result.rows)
      .map((r) => r.row)
      .toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  };

  return Object.fromEntries(
    await Promise.all(tables.map(async ({ name }) => [name, await read(name)] as const)),
  );
};

/** tools/check-rls.sql, core's tenancy guard, as tools/check-rls.sh runs it with psql. */
export const tenancyProblems = async (adminUrl: string) => {
  const tools = resolve(api, '../tools');

  const [before, after] = readFileSync(resolve(tools, 'check-rls.sql'), 'utf8')
    .replaceAll(":'scope'", "'tms'")
    .replaceAll(":'policy'", "'tenant'")
    .split('\\ir no-org-id.sql');

  const listed = readFileSync(resolve(tools, 'no-org-id.sql'), 'utf8');

  if (before === undefined || after === undefined) throw new Error('check-rls.sql has no include');

  const { rows } = await run(adminUrl, before, `${listed}\nselect 1`, after);

  return z
    .array(z.record(z.string(), z.unknown()))
    .parse(rows)
    .map((row) => Object.values(row).join(' '));
};
