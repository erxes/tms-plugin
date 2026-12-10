import { and, asc, eq, exists, getTableColumns, isNull } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { assignments, resources } from '#/db/schema/operations.ts';
import { found } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(resources);

export const lockResource = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(resources).where(eq(resources.id, id)).for('update'))[0],
    'No such resource',
  );

/** Readiness mutations share the departure-first and resource-ID lock order of rescheduling. */
export const lockDepartureResources = (tx: Tx, departureId: string) =>
  tx
    .select({ id: resources.id })
    .from(resources)
    .where(
      exists(
        tx
          .select({ id: assignments.id })
          .from(assignments)
          .where(
            and(
              eq(assignments.resourceId, resources.id),
              eq(assignments.departureId, departureId),
              isNull(assignments.freedAt),
            ),
          ),
      ),
    )
    .orderBy(asc(resources.id))
    .for('update');
