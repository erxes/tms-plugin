import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { PERMISSIONS } from '#/core.ts';
import { db, type Tx, withOrg } from '#/db/client.ts';
import { router } from '#/router.ts';

export const ALL = Object.values(PERMISSIONS);

/** Self-hosted unless `plan` says erxes.io (`saas`) and its tier. */
export type MemberPlan = Pick<PluginMember, 'tier' | 'saas'>;

/** The typed client the UI uses, served in-process as this member. */
export const clientAs = (
  orgId: string,
  permissions: string[] = ALL,
  userId = `user-${orgId}`,
  { tier, saas }: MemberPlan = { tier: 'pro', saas: false },
) => {
  const member: PluginMember = {
    userId,
    orgId,
    role: 'member',
    permissions,
    can: (action) => permissions.includes(action),
    tier,
    access: 'full',
    canChange: () => true,
    saas,
    bundles: [],
  };

  return createRouterClient(router, { context: { member } });
};

export type Client = ReturnType<typeof clientAs>;

/** A list filter of one rule, as core's filter bar puts it in the address. */
export const where = (path: string, value: unknown, op = 'eq') =>
  JSON.stringify({ match: 'all', rules: [{ path, op, value }] });

/** A new organisation id, so each test starts empty. */
export const newOrg = () => `org-${randomUUID().slice(0, 8)}`;

// The stand-ins' tables sit outside row-level security: each organisation's
// rows are picked here, after reading them all.

/** What the plugin published through `core_publish_event`, oldest first. */
export const eventsOf = async (orgId: string) => {
  const { rows } = await db.execute<{
    org_id: string;
    type: string;
    payload: Record<string, unknown>;
    subject_type: string | null;
    subject_id: string | null;
    summary: string | null;
    link: string | null;
    entity_type: string | null;
    entity_id: string | null;
  }>(
    sql`select org_id, type, payload, subject_type, subject_id, summary, link, entity_type, entity_id from test_core_events order by id`,
  );

  return rows.filter((row) => row.org_id === orgId);
};

export const auditOf = async (orgId: string) => {
  const { rows } = await db.execute<{ org_id: string; action: string; target_id: string }>(
    sql`select org_id, action, target_id from test_core_audit order by id`,
  );

  return rows.filter((row) => row.org_id === orgId);
};

/** What the organisation's `action` audit entries say changed, as core was sent it. */
export const auditChangesOf = async (orgId: string, action: string) => {
  const { rows } = await db.execute<{ org_id: string; action: string; changes: unknown }>(
    sql`select org_id, action, changes from test_core_audit order by id`,
  );

  return rows
    .filter((row) => row.org_id === orgId && row.action === action)
    .map((row) => row.changes);
};

/** The organisation's `action` audit entries in full, as core was sent them. */
export const auditEntriesOf = async (orgId: string, action: string) => {
  const { rows } = await db.execute<{
    org_id: string;
    action: string;
    actor_user_id: string | null;
    target_type: string;
    target_id: string;
    target_label: string | null;
    changes: unknown;
    metadata: unknown;
    created_at: string;
  }>(sql`select * from test_core_audit order by id`);

  return rows.filter((row) => row.org_id === orgId && row.action === action);
};

const today = () => new Date().toISOString().slice(0, 10);

export const daysFromNow = (days: number) => {
  const date = new Date(`${today()}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
};

/**
 * A published three-day tour (adult 1,000,000, child 600,000, single
 * supplement 150,000, 10% off from 5 people) with one open departure.
 */
export const openDeparture = async (
  client: Client,
  capacity = 10,
  startInDays = 30,
  currency = 'MNT',
) => {
  const tour = await client.tours.create({
    code: `T${randomUUID().slice(0, 6)}`,
    name: 'Gobi in three days',
    durationDays: 3,
    market: 'domestic',
    description: 'Dunes, canyons and a night in a ger.',
    currency,
    cancellationPolicy: [
      { daysBefore: 30, refundPercent: 100 },
      { daysBefore: 7, refundPercent: 50 },
    ],
  });

  const draft = await client.itineraries.createDraft({ tourId: tour.id });

  await client.itineraries.saveDays({
    id: draft.id,
    days: [1, 2, 3].map((dayNumber) => ({ dayNumber, title: `Day ${dayNumber}` })),
  });
  await client.itineraries.publish({ id: draft.id });
  await client.prices.create({
    tourId: tour.id,
    passengerType: 'adult',
    amount: 1_000_000,
    singleSupplement: 150_000,
  });
  await client.prices.create({
    tourId: tour.id,
    passengerType: 'adult',
    amount: 900_000,
    minPassengers: 5,
  });
  await client.prices.create({ tourId: tour.id, passengerType: 'child', amount: 600_000 });
  await client.tours.setStatus({ id: tour.id, status: 'published' });

  const departure = await client.departures.create({
    tourId: tour.id,
    startDate: daysFromNow(startInDays),
    capacity,
  });

  await client.departures.open({ id: departure.id });

  return { tour, departure };
};

export const people = (count: number, type: 'adult' | 'child' = 'adult') =>
  Array.from({ length: count }, (_, index) => ({
    firstName: `Traveller ${index + 1}`,
    passengerType: type,
  }));

/** Resolves once a session in this database waits on another's row locks, or after `ms`. */
const someoneWaits = async (ms: number): Promise<void> => {
  const { rows } = await db.execute<{ waiting: boolean }>(
    sql`select exists (select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock') as waiting`,
  );

  if (rows[0]?.waiting || ms <= 0) return;

  await sleep(25);
  await someoneWaits(ms - 25);
};

/**
 * `request` racing a change that commits while it runs: the change is made in an open
 * transaction, `request` starts, and the change commits once `request` waits on its locks (or
 * after two seconds, when `request` never waits). Answers what `request` answered.
 */
export const racing = async <T>(
  orgId: string,
  change: (tx: Tx) => Promise<unknown>,
  request: () => Promise<T>,
): Promise<T> => {
  const { outcome } = await withOrg(orgId, async (tx) => {
    await change(tx);

    const settled = request().then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );

    await someoneWaits(2000);

    return { outcome: settled };
  });

  const answer = await outcome;

  if ('error' in answer) throw answer.error;

  return answer.value;
};
