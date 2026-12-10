import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { supplierCommitmentHistory, supplierCommitments } from '#/db/schema/commitments.ts';
import {
  COST_CATEGORIES,
  SERVICE_UNITS,
  suppliers,
  supplierServices,
} from '#/db/schema/operations.ts';
import { Currency, Day, found, Id, Money, Name, Short, Text, TimeOfDay } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(supplierCommitments);

export const commitmentColumns = columns;

export const Commitment = createSelectSchema(supplierCommitments).omit({
  orgId: true,
  sourceKey: true,
});

const Terms = Commitment.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  departureId: true,
  quotationId: true,
  version: true,
});

export const History = createSelectSchema(supplierCommitmentHistory)
  .omit({ orgId: true, updatedAt: true, requestId: true, requestHash: true })
  .extend({
    terms: Terms.extend({
      supplierName: z.string().nullable(),
      serviceName: z.string().nullable(),
    }),
  });

export type CommitmentRow = Omit<typeof supplierCommitments.$inferSelect, 'orgId'>;

export type CommitmentAudit = Pick<
  typeof supplierCommitmentHistory.$inferInsert,
  'action' | 'requestId' | 'requestHash'
>;

const Amount = z
  .number()
  .positive()
  .max(1_000_000)
  .refine((value) => Number(value.toFixed(3)) === value, 'a quantity with up to 3 decimals');

const Price = {
  agreedAmount: Money.nullable().optional(),
  agreedCurrency: Currency.nullable().optional(),
};

export const CommitmentFields = z.object({
  title: Name,
  supplierId: Id.nullable().optional(),
  serviceId: Id.nullable().optional(),
  category: z.enum(COST_CATEGORIES),
  unit: z.enum(SERVICE_UNITS),
  quantity: Amount.nullable().optional(),
  required: z.boolean().optional(),
  startDate: Day,
  endDate: Day,
  startTime: TimeOfDay.nullable().optional(),
  endTime: TimeOfDay.nullable().optional(),
  confirmBy: Day.nullable().optional(),
  cancelBy: Day.nullable().optional(),
  notes: Text.optional(),
  ...Price,
});

export const ChangeCommitment = z.discriminatedUnion('action', [
  z.object({ action: z.literal('edit'), fields: CommitmentFields.partial() }),
  z.object({ action: z.literal('request') }),
  z.object({
    action: z.literal('confirm'),
    confirmedQuantity: Amount,
    reference: Short.optional(),
    cancelBy: Day.nullable().optional(),
    evidenceFileId: Id.nullable().optional(),
    ...Price,
  }),
  z.object({ action: z.literal('reject'), reason: Name }),
  z.object({ action: z.literal('cancel'), reason: Name }),
]);

export const canSeeCommitmentPrice = (member: PluginMember) =>
  member.can(PERMISSIONS.supplierContract) && member.can(PERMISSIONS.costView);

export const hidePrice = <T extends { agreedAmount: number | null; agreedCurrency: string | null }>(
  row: T,
  member: PluginMember,
) => (canSeeCommitmentPrice(member) ? row : { ...row, agreedAmount: null, agreedCurrency: null });

export const loadCommitment = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(supplierCommitments).where(eq(supplierCommitments.id, id)))[0],
    'No such supplier commitment',
  );

export const recordCommitment = async (
  tx: Tx,
  member: PluginMember,
  row: CommitmentRow,
  audit: CommitmentAudit,
  reason?: string,
) => {
  const { id, version, createdAt, updatedAt, departureId, quotationId, sourceKey, ...terms } = row;

  const supplier = row.supplierId
    ? (
        await tx
          .select({ name: suppliers.name })
          .from(suppliers)
          .where(eq(suppliers.id, row.supplierId))
      )[0]
    : undefined;

  const service = row.serviceId
    ? (
        await tx
          .select({ name: supplierServices.name })
          .from(supplierServices)
          .where(eq(supplierServices.id, row.serviceId))
      )[0]
    : undefined;

  await tx.insert(supplierCommitmentHistory).values({
    orgId: member.orgId,
    actorUserId: member.userId,
    commitmentId: id,
    version,
    ...audit,
    terms: { ...terms, supplierName: supplier?.name ?? null, serviceName: service?.name ?? null },
    reason,
  });

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: `tms.supplier_commitment.${audit.action}`,
    targetType: 'departure',
    targetId: departureId,
    changes: { commitmentId: id, version, status: terms.status, ...(reason ? { reason } : {}) },
  });
};
