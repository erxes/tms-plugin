import { and, asc, eq, exists, gt, gte, isNotNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { departures } from '#/db/schema/catalog.ts';
import { supplierCommitments } from '#/db/schema/commitments.ts';
import { tasks } from '#/db/schema/tasks.ts';
import { inOrder } from '#/lib/sequence.ts';
import { timezoneOf } from '../settings/settings.ts';
import { lockCommitmentDeparture } from './commitment-readiness.ts';
import { followUpContext, type FollowUpContext } from './follow-up-rules.ts';
import { followUpsOnDeparture, reconcileFollowUps } from './follow-up-tasks.ts';

const BATCH = 100;

const candidates = (tx: Tx, today: string, after?: string) =>
  tx
    .select({ id: departures.id })
    .from(departures)
    .where(
      and(
        after ? gt(departures.id, after) : undefined,
        or(
          and(
            notInArray(departures.status, ['cancelled', 'completed']),
            gte(departures.endDate, today),
            exists(
              tx
                .select({ one: sql`1` })
                .from(supplierCommitments)
                .where(
                  and(
                    eq(supplierCommitments.departureId, departures.id),
                    ne(supplierCommitments.status, 'cancelled'),
                  ),
                ),
            ),
          ),
          exists(
            tx
              .select({ one: sql`1` })
              .from(tasks)
              .where(and(eq(tasks.departureId, departures.id), isNotNull(tasks.followUpBasis))),
          ),
        ),
      ),
    )
    .orderBy(asc(departures.id))
    .limit(BATCH);

const refreshDeparture = (orgId: string, id: string, context: FollowUpContext) =>
  withOrg(orgId, async (tx) => {
    const departure = await lockCommitmentDeparture(tx, id);

    const rows = await tx
      .select()
      .from(supplierCommitments)
      .where(eq(supplierCommitments.departureId, id));

    const byCommitment = Map.groupBy(
      await followUpsOnDeparture(tx, id),
      (task) => task.supplierCommitmentId,
    );

    await inOrder(rows, (row) =>
      reconcileFollowUps(tx, orgId, row, departure, context, byCommitment.get(row.id) ?? []),
    );
  });

const refreshBatch = async (
  orgId: string,
  context: FollowUpContext,
  after?: string,
): Promise<number> => {
  const batch = await withOrg(orgId, (tx) => candidates(tx, context.today, after));

  await inOrder(batch, ({ id }) => refreshDeparture(orgId, id, context));

  const tail = batch.at(-1);

  return (
    batch.length +
    (tail && batch.length === BATCH ? await refreshBatch(orgId, context, tail.id) : 0)
  );
};

/** Core already schedules this reminder pass for each organisation. No delivery leaves TMS. */
export const refreshSupplierFollowUps = async (orgId: string) =>
  refreshBatch(orgId, followUpContext(await withOrg(orgId, timezoneOf)));
