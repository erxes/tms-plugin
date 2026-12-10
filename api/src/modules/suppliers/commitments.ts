import type { PluginMember } from '@erxes/plugin-sdk';
import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS, unlessGone } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { supplierCommitmentHistory, supplierCommitments } from '#/db/schema/commitments.ts';
import { callsCore, writes } from '#/orpc.ts';
import { timezoneOf } from '../settings/settings.ts';
import { lockCommitmentDeparture } from './commitment-readiness.ts';
import { Id, conflict, found, refuse } from '../shared.ts';
import { contentToken } from '../tours/review.ts';
import {
  canSeeCommitmentPrice,
  ChangeCommitment,
  Commitment,
  commitmentColumns,
  CommitmentFields,
  hidePrice,
  loadCommitment,
  recordCommitment,
} from './commitment-model.ts';
import { followUpContext } from './follow-up-rules.ts';
import { reconcileFollowUps, tasksOf } from './follow-up-tasks.ts';
import { updateFollowUp } from './follow-ups.ts';
import { commitmentChange, validateNewTerms } from './commitment-terms.ts';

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

    await reconcileFollowUps(
      tx,
      member.orgId,
      saved,
      departure,
      followUpContext(await timezoneOf(tx)),
      [],
    );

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

  await reconcileFollowUps(
    tx,
    member.orgId,
    saved,
    departure,
    followUpContext(await timezoneOf(tx)),
    await tasksOf(tx, id),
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

export const commitmentWrites = { create, update, updateFollowUp };
