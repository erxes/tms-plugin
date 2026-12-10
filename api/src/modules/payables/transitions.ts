import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { supplierPayables } from '#/db/schema/payables.ts';
import { writes } from '#/orpc.ts';
import { conflict, found, Name } from '../shared.ts';
import { loadCommitment } from '../suppliers/commitment-model.ts';
import { lockCommitmentDeparture } from '../suppliers/commitment-readiness.ts';
import { contentToken } from '../tours/review.ts';
import {
  APPROVE,
  MANAGE,
  Payable,
  PayableId,
  auditPayable,
  loadPayable,
  readPayable,
} from './model.ts';

const Transition = PayableId.extend({
  expectedVersion: z.int().positive(),
  requestId: z.uuid(),
});

const Reasoned = Transition.extend({ reason: Name });

type Transition = z.infer<typeof Transition> & { reason?: string };

const MOVES = {
  approved: { from: ['draft'], state: 'approved' },
  disputed: { from: ['approved'], state: 'disputed' },
  released: { from: ['disputed'], state: 'approved' },
  cancelled: { from: ['draft', 'approved', 'disputed'], state: 'cancelled' },
} as const;

type Action = keyof typeof MOVES;

const change = async (tx: Tx, member: PluginMember, action: Action, input: Transition) => {
  const first = found(
    (
      await tx
        .select({ departureId: supplierPayables.departureId })
        .from(supplierPayables)
        .where(eq(supplierPayables.id, input.id))
    )[0],
    'No such supplier payable',
  );

  await lockCommitmentDeparture(tx, first.departureId);
  const locked = await loadPayable(tx, input.id);
  const current = await readPayable(tx, locked.id);
  const attempt = contentToken({ action, input, actor: member.userId });

  if (locked.lastTransitionId === input.requestId) {
    if (locked.lastTransitionHash !== attempt)
      throw conflict('This supplier payable request has already been used.');

    return current;
  }

  if (current.version !== input.expectedVersion)
    throw conflict('The supplier payable changed. Reload before saving.');

  const { from, state } = MOVES[action];

  if (
    !(from as readonly string[]).includes(current.state) ||
    !current.remainingAmount ||
    (action === 'cancelled' && current.paidAmount)
  )
    throw conflict('This supplier payable cannot move to that status.');

  if (action === 'approved') {
    const source = await loadCommitment(tx, locked.commitmentId);

    if (source.version !== locked.commitmentVersion)
      throw conflict(
        'The supplier terms changed. Cancel this draft and review the current commitment.',
      );
  }

  await tx
    .update(supplierPayables)
    .set({
      state,
      reason: input.reason ?? null,
      version: current.version + 1,
      lastTransitionId: input.requestId,
      lastTransitionHash: attempt,
    })
    .where(eq(supplierPayables.id, current.id));
  await auditPayable(tx, locked, member.userId, action, {
    from: current.state,
    to: state,
    reason: input.reason ?? null,
  });

  return readPayable(tx, current.id);
};

export const approve = writes(...APPROVE)
  .route({ summary: 'Approve a draft payable whose source supplier terms are unchanged' })
  .input(Transition)
  .output(Payable)
  .handler(({ input, context: { tx, member } }) => change(tx, member, 'approved', input));

export const dispute = writes(...MANAGE)
  .route({ summary: 'Place the unpaid balance of an approved payable in dispute' })
  .input(Reasoned)
  .output(Payable)
  .handler(({ input, context: { tx, member } }) => change(tx, member, 'disputed', input));

export const release = writes(...APPROVE)
  .route({ summary: 'Resolve a dispute so payment recording can resume' })
  .input(Reasoned)
  .output(Payable)
  .handler(({ input, context: { tx, member } }) => change(tx, member, 'released', input));

export const cancel = writes(...APPROVE)
  .route({ summary: 'Cancel an unpaid payable, retaining its history' })
  .input(Reasoned)
  .output(Payable)
  .handler(({ input, context: { tx, member } }) => change(tx, member, 'cancelled', input));
