import type { PluginMember } from '@erxes/plugin-sdk';
import { passCoreError } from '@erxes/plugin-sdk';
import { and, asc, desc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS, unlessGone } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { supplierCommitmentHistory, supplierCommitments } from '#/db/schema/commitments.ts';
import { departures } from '#/db/schema/catalog.ts';
import { suppliers, supplierServices } from '#/db/schema/operations.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { dayIn } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import {
  lockCommitmentDeparture,
  requestOverdue,
  serviceCapacityWarnings,
} from './commitment-readiness.ts';
import { Id, Page, conflict, found, keyset, pageOf, refuse } from '../shared.ts';
import { mayReadFitContent } from '../tours/private-content.ts';
import { contentToken } from '../tours/review.ts';
import {
  canSeeCommitmentPrice,
  ChangeCommitment,
  Commitment,
  commitmentColumns,
  CommitmentFields,
  hidePrice,
  History,
  loadCommitment,
  recordCommitment,
} from './commitment-model.ts';
import { commitmentChange, validateNewTerms, withinDeparture } from './commitment-terms.ts';

const view = PERMISSIONS.view;
const manage = PERMISSIONS.operationManage;

const assertPriceAccess = (
  member: PluginMember,
  fields: { agreedAmount?: number | null; agreedCurrency?: string | null },
) => {
  if (
    (fields.agreedAmount !== undefined || fields.agreedCurrency !== undefined) &&
    !canSeeCommitmentPrice(member)
  )
    throw refuse(
      'FORBIDDEN',
      'You need the supplier contract and cost permissions to change an agreed price.',
    );
};

const replay = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  requestId: string,
  requestHash: string,
) => {
  const [prior] = await tx
    .select({
      actor: supplierCommitmentHistory.actorUserId,
      hash: supplierCommitmentHistory.requestHash,
    })
    .from(supplierCommitmentHistory)
    .where(
      and(
        eq(supplierCommitmentHistory.commitmentId, id),
        eq(supplierCommitmentHistory.requestId, requestId),
      ),
    );

  if (!prior) return null;

  if (prior.actor !== member.userId || prior.hash !== requestHash)
    throw conflict('This supplier commitment request was already used with different details.');

  return hidePrice(await loadCommitment(tx, id), member);
};

const create = writes(manage, view)
  .route({ summary: 'Plan a supplier service on a departure with a retry-safe client ID' })
  .input(CommitmentFields.extend({ id: z.uuid(), departureId: Id }))
  .output(Commitment)
  .handler(async ({ input, context: { tx, member } }) => {
    const departure = await lockCommitmentDeparture(tx, input.departureId);
    const requestHash = contentToken(input);
    const prior = await replay(tx, member, input.id, input.id, requestHash);

    if (prior) return prior;

    if (departure.status === 'cancelled' || departure.status === 'completed')
      throw conflict('Supplier services cannot be planned for a cancelled or completed departure.');

    assertPriceAccess(member, input);
    await validateNewTerms(tx, input, departure);

    const [saved] = await tx
      .insert(supplierCommitments)
      .values({ ...input, orgId: member.orgId })
      .onConflictDoNothing()
      .returning(commitmentColumns);

    if (!saved) throw conflict('This supplier commitment ID is already in use.');
    await recordCommitment(tx, member, saved, { action: 'plan', requestId: input.id, requestHash });

    return hidePrice(saved, member);
  });

const fileOf = async (member: PluginMember, id: string) => {
  const file = found(
    (await unlessGone(core.forOrg(member.orgId).files.get({ id }).catch(passCoreError('files')))) ??
      undefined,
    'No such confirmation file',
  );

  if (
    file.actorType !== 'user' ||
    file.actorId !== member.userId ||
    file.public ||
    file.status !== 'ready'
  )
    throw refuse('FORBIDDEN', 'Attach a private, ready file you uploaded to this organisation.');
};

const Change = z.object({
  id: Id,
  requestId: z.uuid(),
  expectedVersion: z.int().positive(),
  change: ChangeCommitment,
});

const saveChange = async (
  tx: Tx,
  member: PluginMember,
  input: z.infer<typeof Change>,
  requestHash: string,
) => {
  const { id, requestId, change } = input;
  const first = await loadCommitment(tx, id);
  const departure = await lockCommitmentDeparture(tx, first.departureId);
  const prior = await replay(tx, member, id, requestId, requestHash);

  if (prior) return prior;

  const current = await loadCommitment(tx, id);

  if (current.version !== input.expectedVersion)
    throw conflict('The supplier commitment changed. Reload before saving.');

  if (departure.status === 'completed')
    throw conflict('A completed departure keeps its supplier history unchanged.');

  if (departure.status === 'cancelled' && change.action !== 'cancel')
    throw conflict('Only supplier cancellation can be recorded after cancelling a departure.');

  if (change.action === 'edit' || change.action === 'confirm')
    assertPriceAccess(member, change.action === 'edit' ? change.fields : change);

  const fields = await commitmentChange(tx, current, change, departure);

  const [row] = await tx
    .update(supplierCommitments)
    .set({ ...fields, version: current.version + 1 })
    .where(eq(supplierCommitments.id, id))
    .returning(commitmentColumns);

  const saved = found(row, 'No such supplier commitment');

  await recordCommitment(
    tx,
    member,
    saved,
    { action: change.action, requestId, requestHash },
    'reason' in change ? change.reason : undefined,
  );

  return hidePrice(saved, member);
};

const update = callsCore(manage, view)
  .route({
    summary:
      'Edit, request, confirm, reject or cancel a supplier commitment with version and retry checks',
  })
  .input(Change)
  .output(Commitment)
  .handler(async ({ input, context: { member } }) => {
    const requestHash = contentToken(input);

    if (input.change.action === 'confirm' && input.change.evidenceFileId) {
      const prior = await withOrg(member.orgId, async (tx) => {
        await loadCommitment(tx, input.id);

        return replay(tx, member, input.id, input.requestId, requestHash);
      });

      if (prior) return prior;
      await fileOf(member, input.change.evidenceFileId);
    }

    return withOrg(member.orgId, (tx) => saveChange(tx, member, input, requestHash));
  });

const Summary = Commitment.extend({
  departureCode: z.string(),
  departureStatus: z.string(),
  supplierName: z.string().nullable(),
  serviceName: z.string().nullable(),
  capacityConflict: z.boolean(),
  overdue: z.boolean(),
  outsideDeparture: z.boolean(),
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
    Page.extend({ departureId: Id.optional(), supplierId: Id.optional() }).refine(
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
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    const { items, nextCursor } = pageOf(rows, input.limit);
    const conflicts = await serviceCapacityWarnings(tx, items);
    const today = dayIn(await timezoneOf(tx));

    return {
      items: items.map(
        ({ serviceCapacity, serviceUnit, departureStart, departureEnd, ...row }) => ({
          ...hideFitDayTitle(hidePrice(row, member), row, member),
          capacityConflict: conflicts.has(row.id),
          overdue: requestOverdue(row, today),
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
        terms: hideFitDayTitle(hidePrice(row.terms, member), commitment, member),
      })),
      nextVersion: rows.length > input.limit ? (items.at(-1)?.version ?? null) : null,
    };
  });

export const commitmentProcedures = { create, update, list, history };
