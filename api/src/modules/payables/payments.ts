import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import {
  SUPPLIER_PAYMENT_METHODS,
  supplierPayables,
  supplierPayablePayments,
} from '#/db/schema/payables.ts';
import { dayIn } from '#/lib/days.ts';
import { callsCore, reads } from '#/orpc.ts';
import { RateFields, rateFor } from '../costing/rates.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, Day, found, Id, Money, Name, refuse } from '../shared.ts';
import { checkSupplierEvidence } from '../suppliers/evidence.ts';
import { contentToken } from '../tours/review.ts';
import {
  PAY,
  READ,
  PayableId,
  SupplierPayment,
  auditPayable,
  loadPayable,
  paymentWithValue,
  readPayable,
} from './model.ts';

const Payment = z.object({
  id: z.uuid(),
  payableId: Id,
  amount: Money.positive(),
  paidOn: Day,
  method: z.enum(SUPPLIER_PAYMENT_METHODS),
  reference: Name,
  evidenceFileId: Id.optional(),
  ...RateFields,
});

const values = (tx: Tx) =>
  tx
    .select(paymentWithValue)
    .from(supplierPayablePayments)
    .innerJoin(supplierPayables, eq(supplierPayables.id, supplierPayablePayments.payableId));

const readPayment = async (tx: Tx, id: string) => {
  const row = found(
    (await values(tx).where(eq(supplierPayablePayments.id, id)))[0],
    'No such supplier payment',
  );

  const result = SupplierPayment.safeParse(row);

  if (!result.success)
    throw refuse('BAD_REQUEST', 'The converted supplier payment exceeds the supported amount.');

  return result.data;
};

const save = async (tx: Tx, member: PluginMember, input: z.infer<typeof Payment>) => {
  const { id, payableId, amount, paidOn, method, reference, evidenceFileId, ...fx } = input;
  const locked = await loadPayable(tx, payableId);
  const requestHash = contentToken({ ...input, id: undefined, reference: reference.toLowerCase() });

  const rows = await tx
    .select()
    .from(supplierPayablePayments)
    .where(
      or(
        eq(supplierPayablePayments.id, id),
        and(
          eq(supplierPayablePayments.payableId, payableId),
          sql`lower(${supplierPayablePayments.reference}) = lower(${reference})`,
        ),
      ),
    );

  const prior = rows.find((row) => row.id === id) ?? rows[0];

  if (prior) {
    if (prior.requestHash !== requestHash)
      throw conflict(
        'This supplier payment reference was already recorded with different details.',
      );

    return readPayment(tx, prior.id);
  }

  const current = await readPayable(tx, payableId);

  if (current.state !== 'approved' || amount > current.remainingAmount)
    throw conflict(
      'Record payment only against the unpaid balance of an approved supplier payable.',
    );

  if (paidOn > dayIn(await timezoneOf(tx)))
    throw refuse('BAD_REQUEST', 'A recorded supplier payment cannot be dated in the future.');

  const exchangeRate = rateFor(fx, locked.currency, locked.tourCurrency);

  const [saved] = await tx
    .insert(supplierPayablePayments)
    .values({
      id,
      orgId: member.orgId,
      payableId,
      amount,
      paidOn,
      method,
      reference,
      evidenceFileId,
      exchangeRate,
      requestHash,
      createdBy: member.userId,
    })
    .onConflictDoNothing()
    .returning({ id: supplierPayablePayments.id });

  if (!saved) throw conflict('This supplier payment is already recorded.');

  await tx
    .update(supplierPayables)
    .set({ version: locked.version + 1 })
    .where(eq(supplierPayables.id, payableId));
  await auditPayable(tx, locked, member.userId, 'paid', {
    paymentId: id,
    amount,
    exchangeRate,
    currency: locked.currency,
    paidOn,
    method,
  });

  return readPayment(tx, id);
};

export const listPayments = reads(...READ)
  .route({
    summary: 'Read immutable supplier payment records, including their actual exchange rates',
  })
  .input(PayableId)
  .output(z.array(SupplierPayment))
  .handler(({ input, context: { tx } }) =>
    values(tx)
      .where(eq(supplierPayablePayments.payableId, input.id))
      .orderBy(asc(supplierPayablePayments.paidOn), asc(supplierPayablePayments.id)),
  );

export const recordPayment = callsCore(...PAY)
  .route({ summary: 'Record an external supplier payment without initiating any money movement' })
  .input(Payment)
  .output(SupplierPayment)
  .handler(async ({ input, context: { member } }) => {
    if (input.evidenceFileId) await checkSupplierEvidence(member, input.evidenceFileId);

    return withOrg(member.orgId, (tx) => save(tx, member, input));
  });
