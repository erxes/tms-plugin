import { eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { PAYABLE_STATES, supplierPayables, supplierPayablePayments } from '#/db/schema/payables.ts';
import { convertMinor } from '../costing/valuation.ts';
import { found, Id, refuse } from '../shared.ts';

export const READ = [PERMISSIONS.costView, PERMISSIONS.supplierContract] as const;
export const MANAGE = [PERMISSIONS.costManage, ...READ] as const;
export const APPROVE = [PERMISSIONS.costApprove, ...READ] as const;
export const PAY = [PERMISSIONS.paymentRecord, ...READ] as const;

const { orgId, requestHash, lastTransitionId, lastTransitionHash, ...columns } =
  getTableColumns(supplierPayables);

const {
  orgId: paymentOrg,
  requestHash: paymentHash,
  updatedAt: paymentUpdated,
  ...paymentColumns
} = getTableColumns(supplierPayablePayments);

const from = sql`${supplierPayables.currency}`;
const to = sql`${supplierPayables.tourCurrency}`;
const basis = sql`${supplierPayables.exchangeRate}`;

const paymentTotal = sql<number>`(select coalesce(sum(${supplierPayablePayments.amount}), 0)
  from ${supplierPayablePayments} where ${supplierPayablePayments.payableId} = ${supplierPayables.id})`;

const outstanding = sql`(case when ${supplierPayables.state} = 'cancelled' then 0
  else ${supplierPayables.amount} - ${paymentTotal} end)`;

export const remainingValue = convertMinor(outstanding, from, to, basis).mapWith(Number);

const statuses = [...PAYABLE_STATES, 'partially_paid', 'paid'] as const;

type Status = (typeof statuses)[number];

export const payableColumns = {
  ...columns,
  // Keep the correlated identifiers qualified on the single-table detail read.
  paidAmount: sql<number>`${paymentTotal}`.mapWith(Number),
  remainingAmount: sql<number>`${outstanding}`.mapWith(Number),
  convertedAmount: convertMinor(sql`${supplierPayables.amount}`, from, to, basis).mapWith(Number),
  convertedRemaining: remainingValue,
  status: sql<Status>`case
    when ${supplierPayables.state} <> 'approved' then ${supplierPayables.state}
    when ${paymentTotal} = ${supplierPayables.amount} then 'paid'
    when ${paymentTotal} > 0 then 'partially_paid'
    else 'approved' end`,
};

export const Payable = createSelectSchema(supplierPayables)
  .omit({
    orgId: true,
    requestHash: true,
    lastTransitionHash: true,
    lastTransitionId: true,
  })
  .extend({
    paidAmount: z.int().nonnegative(),
    remainingAmount: z.int().nonnegative(),
    convertedAmount: z.int().nonnegative(),
    convertedRemaining: z.int().nonnegative(),
    status: z.enum(statuses),
  });

export const SupplierPayment = createSelectSchema(supplierPayablePayments)
  .omit({ orgId: true, requestHash: true, updatedAt: true })
  .extend({ convertedAmount: z.int().nonnegative() });

export const paymentWithValue = {
  ...paymentColumns,
  convertedAmount: convertMinor(
    sql`${supplierPayablePayments.amount}`,
    from,
    to,
    sql`${supplierPayablePayments.exchangeRate}`,
  ).mapWith(Number),
};

export const PayableItem = Payable.extend({ supplierName: z.string() });
export const PayableId = z.object({ id: Id });

export const loadPayable = async (tx: Tx, id: string) =>
  found(
    (await tx.select().from(supplierPayables).where(eq(supplierPayables.id, id)).for('update'))[0],
    'No such supplier payable',
  );

export const readPayable = async (tx: Tx, id: string) => {
  const row = found(
    (await tx.select(payableColumns).from(supplierPayables).where(eq(supplierPayables.id, id)))[0],
    'No such supplier payable',
  );

  const parsed = Payable.safeParse(row);

  if (!parsed.success)
    throw refuse('BAD_REQUEST', 'The converted payable exceeds the supported amount.');

  return parsed.data;
};

export const auditPayable = (
  tx: Tx,
  row: typeof supplierPayables.$inferSelect,
  userId: string,
  action: 'created' | 'approved' | 'disputed' | 'released' | 'cancelled' | 'paid',
  facts: Record<string, unknown> = {},
) =>
  recordAudit(tx, {
    orgId: row.orgId,
    userId,
    targetType: 'departure',
    targetId: row.departureId,
    action: `tms.supplier_payable.${action}`,
    metadata: { payableId: row.id, commitmentId: row.commitmentId, ...facts },
  });
