import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client, type QueryResult } from 'pg';
import { inOrder } from '#/lib/sequence.ts';

// Throwaway databases on DATA_TEST_URL's server, each owned by a role without BYPASSRLS, like
// the plugin role core creates, with core's tenant functions installed.
const adminUrl = process.env.DATA_TEST_URL;

if (!adminUrl) {
  throw new Error(
    'Set DATA_TEST_URL to a Postgres superuser, e.g. postgres://postgres:postgres@127.0.0.1:5432/postgres',
  );
}

const ROLE = 'tms_test';

// Core's tenant functions, which plugin migrations call.
const CORE_FUNCTIONS = readFileSync(new URL('./core-functions.sql', import.meta.url), 'utf8');

// Stand-ins for core's event and audit functions, which procedures call.
const CORE_STAND_INS = readFileSync(
  new URL('./core-stand-ins.sql', import.meta.url),
  'utf8',
).replace('TO ROLE;', `TO ${ROLE};`);

const urlOf = (name: string, role?: string) => {
  const url = new URL(adminUrl);

  url.pathname = `/${name}`;

  if (role) {
    url.username = role;
    url.password = role;
  }

  return url.toString();
};

/** Runs the statements in order on one connection and returns the last one's result. */
export const run = async (url: string, statement: string, ...more: string[]) => {
  const client = new Client({ connectionString: url });

  await client.connect();

  try {
    let result: QueryResult = await client.query(statement);

    await inOrder(more, async (next) => {
      result = await client.query(next);
    });

    return result;
  } finally {
    await client.end();
  }
};

const roles = (async () => {
  await run(
    adminUrl,
    `DO $$ BEGIN CREATE ROLE ${ROLE} LOGIN NOBYPASSRLS PASSWORD '${ROLE}';
     EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`,
  );

  // Core's role for plugins' views (the manifest's `relations`), which migrations grant to.
  await run(
    adminUrl,
    `DO $$ BEGIN CREATE ROLE erxes_core_reader NOLOGIN NOBYPASSRLS;
     EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`,
  );
})();

/**
 * A new database with only core's tenant functions, as core gives a plugin: `url` signs in as
 * its owner, the role the API and migrations use; `adminUrl` as the superuser, which row-level
 * security doesn't limit.
 */
export const throwawayDatabase = async () => {
  await roles;

  const name = `tms_test_${randomBytes(4).toString('hex')}`;

  await run(adminUrl, `CREATE DATABASE ${name} OWNER ${ROLE}`);
  await run(urlOf(name), CORE_FUNCTIONS);

  return {
    url: urlOf(name, ROLE),
    adminUrl: urlOf(name),
    drop: () => run(adminUrl, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`),
  };
};

/** Core's event, audit and job functions, which procedures call, writing to test tables. */
export const installStandIns = (url: string) => run(url, CORE_STAND_INS);
