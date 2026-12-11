import type { Invoice, Refund } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { refundAttempts } from '#/db/schema/refunds.ts';
import { conflict, found } from '../shared.ts';
import { type FxOf, toInvoice } from './invoiceFx.ts';
import { checkedInvoice, type SelectedPayment } from './refundBalances.ts';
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
  options: { from?: 'pending' | 'uncertain'; evidence?: string } = {},
) => {
  const [changed] = await tx
    .update(refundAttempts)
    .set({ status })
    .where(
      and(
        eq(refundAttempts.id, attempt.id),
        options.from ? eq(refundAttempts.status, options.from) : active,
      ),
    )
    .returning({ id: refundAttempts.id });

  if (changed) await audit(tx, member, attempt, status, options.evidence);

  return Boolean(changed);
};

// Once this commits, a crash is indistinguishable from an in-flight Core request.
// A pending reservation may be closed only before this transition wins.
export const markDispatched = (member: PluginMember, attempt: RefundAttempt) =>
  withOrg(member.orgId, async (tx) => {
    const [changed] = await tx
      .update(refundAttempts)
      .set({ status: 'uncertain' })
      .where(and(eq(refundAttempts.id, attempt.id), eq(refundAttempts.status, 'pending')))
      .returning({ id: refundAttempts.id });

    if (!changed) throw refundUnconfirmed();
  });

// Core doesn't expose its dedupe key on refund list responses. The reference in the reason
// lets us identify the exact committed refund after a lost response without resending it.
export const refundReference = (attempt: RefundAttempt) => `[TMS refund ${attempt.id}] `;

export const settlementReference = (attempt: RefundAttempt) =>
  `${refundReference(attempt)}External settlement: `;

export const matchesRefund = (
  row: Refund,
  payment: FxOf & { invoiceId: string },
  attempt: RefundAttempt,
) =>
  row.invoiceId === payment.invoiceId &&
  row.amount === toInvoice(payment, attempt.amount) &&
  ((row.requestedByType === 'plugin' &&
    row.requestedBy === 'tms' &&
    row.method === (attempt.manual ? 'manual' : 'gateway') &&
    row.reason.startsWith(refundReference(attempt))) ||
    (row.requestedByType === 'user' &&
      !!row.requestedBy &&
      row.method === 'manual' &&
      row.reason.startsWith(settlementReference(attempt)) &&
      row.reason.length > settlementReference(attempt).length));

export const matchingRefunds = async (
  member: PluginMember,
  attempt: RefundAttempt,
  payment: SelectedPayment,
) => {
  const { data } = await core.forOrg(member.orgId).payments.refunds({ id: payment.invoiceId });

  return data.filter((row) => matchesRefund(row, payment, attempt));
};

export const fetchRefundInvoice = async (member: PluginMember, payment: SelectedPayment) =>
  checkedInvoice(
    await core.forOrg(member.orgId).payments.getInvoice({ id: payment.invoiceId }),
    payment,
  );

export const finishRefund = (
  member: PluginMember,
  attempt: RefundAttempt,
  invoice: Invoice,
  refund: Refund,
) =>
  withOrg(member.orgId, async (tx) => {
    const payment = found(
      await syncInvoiceIn(tx, member.orgId, invoice, member.userId),
      'No such payment',
    );

    await noteAttempt(tx, member, attempt, 'succeeded', { evidence: `Core refund ${refund.id}` });

    return payment;
  });
