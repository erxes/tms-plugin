import { and, asc, eq, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import type { PluginMember } from '@erxes/plugin-sdk';
import { type Tx, withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { supplierPayables } from '#/db/schema/payables.ts';
import { callsCore, reads } from '#/orpc.ts';
import { RateFields, rateFor } from '../costing/rates.ts';
import { conflict, Currency, Day, found, Id, Name } from '../shared.ts';
import { loadCommitment } from '../suppliers/commitment-model.ts';
import { lockCommitmentDeparture } from '../suppliers/commitment-readiness.ts';
import { checkSupplierEvidence } from '../suppliers/evidence.ts';
import { contentToken } from '../tours/review.ts';
import {
  MANAGE,
  READ,
  Payable,
  PayableItem,
  auditPayable,
  payableColumns,
  readPayable,
} from './model.ts';
import { listPayments, recordPayment } from './payments.ts';
import { approve, cancel, dispute, release } from './transitions.ts';

const Create = z.object({
  id: z.uuid(),
  commitmentId: Id,
  expectedCommitmentVersion: z.int().positive(),
  dueDate: Day,
  invoiceReference: Name,
  evidenceFileId: Id.optional(),
  ...RateFields,
});

type Create = z.infer<typeof Create>;

const confirmedTerms = async (tx: Tx, commitmentId: string, expectedCommitmentVersion: number) => {
  const source = await loadCommitment(tx, commitmentId);

  if (source.version !== expectedCommitmentVersion)
    throw conflict('The supplier commitment changed. Reload before saving.');

  const { supplierId, agreedAmount, agreedCurrency } = source;
  const currency = Currency.safeParse(agreedCurrency);

  if (
    source.status !== 'confirmed' ||
    !source.quantity ||
    (source.confirmedQuantity ?? 0) < source.quantity ||
    !supplierId ||
    !agreedAmount ||
    !currency.success
  )
    throw conflict(
      'A payable needs a fully confirmed commitment with an agreed amount and currency.',
    );

  return { supplierId, amount: agreedAmount, currency: currency.data, version: source.version };
};

const createIn = async (tx: Tx, member: PluginMember, input: Create, departureId: string) => {
  const {
    id,
    commitmentId,
    expectedCommitmentVersion,
    dueDate,
    invoiceReference,
    evidenceFileId,
    ...fx
  } = input;

  const departure = await lockCommitmentDeparture(tx, departureId);
  const requestHash = contentToken({ ...input, id: undefined });

  const existing = await tx
    .select()
    .from(supplierPayables)
    .where(
      or(
        eq(supplierPayables.id, id),
        and(
          eq(supplierPayables.commitmentId, commitmentId),
          ne(supplierPayables.state, 'cancelled'),
        ),
      ),
    );

  const prior = existing.find((row) => row.id === id) ?? existing[0];

  if (prior) {
    if (prior.requestHash !== requestHash)
      throw conflict('A payable already exists with different details.');

    return readPayable(tx, prior.id);
  }

  const { supplierId, amount, currency, version } = await confirmedTerms(
    tx,
    commitmentId,
    expectedCommitmentVersion,
  );

  const { currency: tourCurrency } = found(
    (
      await tx
        .select({ currency: tours.currency })
        .from(tours)
        .where(eq(tours.id, departure.tourId))
    )[0],
    'No such departure',
  );

  const [saved] = await tx
    .insert(supplierPayables)
    .values({
      id,
      orgId: member.orgId,
      commitmentId,
      commitmentVersion: version,
      departureId,
      supplierId,
      amount,
      currency,
      tourCurrency,
      dueDate,
      invoiceReference,
      exchangeRate: rateFor(fx, currency, tourCurrency),
      evidenceFileId,
      requestHash,
      createdBy: member.userId,
    })
    .onConflictDoNothing()
    .returning();

  if (!saved)
    throw conflict('This supplier payable could not be created because it already exists.');

  await auditPayable(tx, saved, member.userId, 'created', {
    amount: saved.amount,
    currency: saved.currency,
    tourCurrency,
    exchangeRate: saved.exchangeRate,
    dueDate,
  });

  return readPayable(tx, saved.id);
};

const create = callsCore(...MANAGE)
  .route({
    summary: 'Draft a payable in the agreed currency from a fully confirmed supplier commitment',
  })
  .input(Create)
  .output(Payable)
  .handler(async ({ input, context: { member } }) => {
    const commitment = await withOrg(member.orgId, (tx) => loadCommitment(tx, input.commitmentId));

    if (input.evidenceFileId) await checkSupplierEvidence(member, input.evidenceFileId);

    return withOrg(member.orgId, (tx) => createIn(tx, member, input, commitment.departureId));
  });

const list = reads(...READ)
  .route({
    summary:
      'List supplier payables, including outstanding original and converted balances, for a departure',
  })
  .input(z.object({ departureId: Id }))
  .output(z.array(PayableItem))
  .handler(({ input, context: { tx } }) =>
    tx
      .select({
        ...payableColumns,
        supplierName: suppliers.name,
      })
      .from(supplierPayables)
      .innerJoin(suppliers, eq(suppliers.id, supplierPayables.supplierId))
      .where(eq(supplierPayables.departureId, input.departureId))
      .orderBy(asc(supplierPayables.dueDate), asc(supplierPayables.id)),
  );

export const payableProcedures = {
  create,
  list,
  approve,
  cancel,
  dispute,
  release,
  listPayments,
  recordPayment,
};
