import type { Invoice, Refund } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { refundAttempts } from '#/db/schema/refunds.ts';
import { conflict, found } from '../shared.ts';
import { syncInvoiceIn } from './payments.ts';

export type RefundAttempt = typeof refundAttempts.$inferSelect;

const active = inArray(refundAttempts.status, ['pending', 'uncertain']);

export const attemptByKey = async (tx: Tx, requestKey: string) =>
  (await tx.select().from(refundAttempts).where(eq(refundAttempts.requestKey, requestKey)))[0];

export const activeRefund = async (tx: Tx, bookingId: string) =>
  (
    await tx
      .select()
      .from(refundAttempts)
      .where(and(eq(refundAttempts.bookingId, bookingId), active))
  )[0];

export const requireNoActiveRefund = async (tx: Tx, bookingIds: string[]) => {
  const [attempt] = await tx
    .select({ id: refundAttempts.id })
    .from(refundAttempts)
    .where(and(inArray(refundAttempts.bookingId, bookingIds), active))
    .limit(1);

  if (attempt) throw refundUnconfirmed();
};

export const refundUnconfirmed = () =>
  conflict('Refund outcome unconfirmed. Check its status before making another refund.');

export const reserveRefund = async (
  tx: Tx,
  member: PluginMember,
  request: Omit<typeof refundAttempts.$inferInsert, 'orgId'>,
  reason: string,
) => {
  const [row] = await tx
    .insert(refundAttempts)
    .values({ ...request, orgId: member.orgId })
    .onConflictDoNothing()
    .returning();

  if (!row) throw refundUnconfirmed();

  await audit(tx, member, row, 'requested', reason);

  return row;
};

const audit = (
  tx: Tx,
  member: PluginMember,
  attempt: RefundAttempt,
  status: RefundAttempt['status'] | 'requested',
  reason?: string,
) =>
  recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: `tms.booking.refund.${status}`,
    targetType: 'booking',
    targetId: attempt.bookingId,
    changes: {
      attemptId: attempt.id,
      paymentId: attempt.paymentId,
      amount: attempt.amount,
      ...(reason && { reason }),
    },
    metadata: { method: attempt.manual ? 'manual' : 'gateway' },
  });

export const noteAttempt = async (
  tx: Tx,
  member: PluginMember,
  attempt: RefundAttempt,
  status: RefundAttempt['status'],
) => {
  const [changed] = await tx
    .update(refundAttempts)
    .set({ status })
    .where(
      and(
        eq(refundAttempts.id, attempt.id),
        status === 'uncertain' ? eq(refundAttempts.status, 'pending') : active,
      ),
    )
    .returning({ id: refundAttempts.id });

  if (changed) await audit(tx, member, attempt, status);
};

// Core doesn't expose its dedupe key on refund list responses. The reference in the reason
// lets us identify the exact committed refund after a lost response without resending it.
export const refundReference = (attempt: RefundAttempt) => `[TMS refund ${attempt.id}] `;

export const matchesRefund = (row: Refund, invoiceId: string, attempt: RefundAttempt) =>
  row.invoiceId === invoiceId &&
  row.requestedByType === 'plugin' &&
  row.requestedBy === 'tms' &&
  row.amount === attempt.amount &&
  row.method === (attempt.manual ? 'manual' : 'gateway') &&
  row.reason.startsWith(refundReference(attempt));

export const finishRefund = (member: PluginMember, attempt: RefundAttempt, invoice: Invoice) =>
  withOrg(member.orgId, async (tx) => {
    const payment = found(
      await syncInvoiceIn(tx, member.orgId, invoice, member.userId),
      'No such payment',
    );

    await noteAttempt(tx, member, attempt, 'succeeded');

    return payment;
  });
