import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, desc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { supplierCommitmentHistory, supplierCommitments } from '#/db/schema/commitments.ts';
import { departures } from '#/db/schema/catalog.ts';
import { suppliers, supplierServices } from '#/db/schema/operations.ts';
import { reads } from '#/orpc.ts';
import { timezoneOf } from '../settings/settings.ts';
import { Id, Page, keyset, pageOf } from '../shared.ts';
import { mayReadFitContent } from '../tours/private-content.ts';
import { requestOverdue, serviceCapacityWarnings } from './commitment-readiness.ts';
import {
  Commitment,
  commitmentColumns,
  hidePrice,
  History,
  loadCommitment,
} from './commitment-model.ts';
import { followUpContext } from './follow-up-rules.ts';
import { FollowUp, followUpDetails, followUpTasksByCommitment } from './follow-up-tasks.ts';
import { canManageFollowUps } from './follow-ups.ts';
import { withinDeparture } from './commitment-terms.ts';

const view = PERMISSIONS.view;

const Summary = Commitment.extend({
  departureCode: z.string(),
  departureStatus: z.string(),
  supplierName: z.string().nullable(),
  serviceName: z.string().nullable(),
  capacityConflict: z.boolean(),
  overdue: z.boolean(),
  outsideDeparture: z.boolean(),
  followUps: z.array(FollowUp),
});

const selectSummary = (tx: Tx) =>
  tx
    .select({
      ...commitmentColumns,
      departureCode: departures.code,
      departureStatus: departures.status,
      supplierName: suppliers.name,
      serviceName: supplierServices.name,
      serviceCapacity: supplierServices.capacity,
      serviceUnit: supplierServices.unit,
      departureStart: departures.startDate,
      departureEnd: departures.endDate,
    })
    .from(supplierCommitments)
    .innerJoin(departures, eq(departures.id, supplierCommitments.departureId))
    .leftJoin(suppliers, eq(suppliers.id, supplierCommitments.supplierId))
    .leftJoin(supplierServices, eq(supplierServices.id, supplierCommitments.serviceId));

const hideFitDayTitle = <T extends { title: string; supplierName: string | null }>(
  row: T,
  commitment: Pick<typeof supplierCommitments.$inferSelect, 'quotationId' | 'sourceKey'>,
  member: PluginMember,
) =>
  commitment.quotationId && commitment.sourceKey?.startsWith('day:') && !mayReadFitContent(member)
    ? { ...row, title: row.supplierName || 'FIT supplier service' }
    : row;

const list = reads(view)
  .route({
    summary:
      'List dated commitments for one departure or supplier without exposing restricted prices',
  })
  .input(
    Page.extend({
      departureId: Id.optional(),
      supplierId: Id.optional(),
      id: Id.optional(),
    }).refine(
      (input) => Boolean(input.departureId || input.supplierId),
      'Select a departure or a supplier',
    ),
  )
  .output(z.object({ items: z.array(Summary), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = keyset(
      supplierCommitments,
      supplierCommitments.id,
      [supplierCommitments.createdAt],
      'desc',
      input.cursor,
    );

    const rows = await selectSummary(tx)
      .where(
        and(
          input.departureId ? eq(supplierCommitments.departureId, input.departureId) : undefined,
          input.supplierId ? eq(supplierCommitments.supplierId, input.supplierId) : undefined,
          input.id ? eq(supplierCommitments.id, input.id) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    const { items, nextCursor } = pageOf(rows, input.limit);
    const conflicts = await serviceCapacityWarnings(tx, items);
    const context = followUpContext(await timezoneOf(tx));

    const tasks = await followUpTasksByCommitment(
      tx,
      items.map(({ id }) => id),
    );

    return {
      items: items.map(
        ({ serviceCapacity, serviceUnit, departureStart, departureEnd, ...row }) => ({
          ...hideFitDayTitle(hidePrice(row, member), row, member),
          notes: canManageFollowUps(member) ? row.notes : '',
          followUps: followUpDetails(
            row,
            {
              id: row.departureId,
              status: row.departureStatus,
              startDate: departureStart,
              endDate: departureEnd,
            },
            tasks.get(row.id) ?? [],
            context,
            canManageFollowUps(member),
          ),
          capacityConflict: conflicts.has(row.id),
          overdue: requestOverdue(row, context.today),
          outsideDeparture: !withinDeparture(row, {
            startDate: departureStart,
            endDate: departureEnd,
          }),
        }),
      ),
      nextCursor,
    };
  });

const history = reads(view)
  .route({
    summary: 'Read recorded supplier terms by version, with prices restricted to finance users',
  })
  .input(
    Page.omit({ cursor: true }).extend({ id: Id, beforeVersion: z.int().positive().optional() }),
  )
  .output(z.object({ items: z.array(History), nextVersion: z.int().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const commitment = await loadCommitment(tx, input.id);

    const rows = await tx
      .select()
      .from(supplierCommitmentHistory)
      .where(
        and(
          eq(supplierCommitmentHistory.commitmentId, input.id),
          input.beforeVersion
            ? lt(supplierCommitmentHistory.version, input.beforeVersion)
            : undefined,
        ),
      )
      .orderBy(desc(supplierCommitmentHistory.version), asc(supplierCommitmentHistory.id))
      .limit(input.limit + 1);

    const items = rows.slice(0, input.limit);

    return {
      items: items.map((row) => ({
        ...row,
        reason: canManageFollowUps(member) ? row.reason : null,
        terms: {
          ...hideFitDayTitle(hidePrice(row.terms, member), commitment, member),
          notes: canManageFollowUps(member) ? row.terms.notes : '',
        },
      })),
      nextVersion: rows.length > input.limit ? (items.at(-1)?.version ?? null) : null,
    };
  });

export const commitmentReads = { list, history };
