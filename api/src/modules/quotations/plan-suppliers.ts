import { inArray } from 'drizzle-orm';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { supplierCommitments } from '#/db/schema/commitments.ts';
import { suppliers, supplierServices } from '#/db/schema/operations.ts';
import { addDays } from '#/lib/days.ts';
import { inOrder } from '#/lib/sequence.ts';
import { commitmentColumns, recordCommitment } from '../suppliers/commitment-model.ts';
import { contentToken } from '../tours/review.ts';
import type { linesOf, QuotationRow } from './model.ts';

type PlanDates = { id: string; startDate: string; endDate: string };

type Lines = Awaited<ReturnType<typeof linesOf>>;

export const supplierNeeds = (quote: QuotationRow, lines: Lines) => {
  const requirements = lines.flatMap((line) =>
    line.supplierId
      ? [
          {
            id: line.id,
            sourceKey: `line:${line.id}`,
            description: line.description,
            supplierId: line.supplierId,
            serviceId: line.serviceId,
            dayNumber: line.dayNumber,
            quantity: Number(line.quantity),
            title: '',
          },
        ]
      : [],
  );

  const days = quote.days.flatMap((day, position) =>
    day.supplierId &&
    !requirements.some(
      (line) => line.supplierId === day.supplierId && line.dayNumber === day.dayNumber,
    )
      ? [
          {
            id: `day-${position}`,
            sourceKey: `day:${position}`,
            description: day.title,
            supplierId: day.supplierId,
            serviceId: null,
            dayNumber: day.dayNumber,
            quantity: null,
            title: day.title,
          },
        ]
      : [],
  );

  return [...requirements, ...days];
};

const plannedServices = (tx: Tx, needs: ReturnType<typeof supplierNeeds>) => {
  return tx
    .select({
      id: supplierServices.id,
      name: supplierServices.name,
      category: supplierServices.category,
      unit: supplierServices.unit,
    })
    .from(supplierServices)
    .where(
      inArray(
        supplierServices.id,
        needs.flatMap(({ serviceId }) => (serviceId ? [serviceId] : [])),
      ),
    );
};

/** Keep quoted supplier requirements linked to the booked revision. A quote is never confirmation. */
export const planQuoteSuppliers = async (
  tx: Tx,
  member: PluginMember,
  departure: PlanDates,
  quote: QuotationRow,
  lines: Lines,
) => {
  const needs = supplierNeeds(quote, lines);

  if (!needs.length) return;

  const directory = await tx
    .select({ id: suppliers.id, name: suppliers.name })
    .from(suppliers)
    .where(
      inArray(
        suppliers.id,
        needs.map(({ supplierId }) => supplierId),
      ),
    );

  const services = await plannedServices(tx, needs);
  const bySupplier = new Map(directory.map((row) => [row.id, row.name]));
  const byService = new Map(services.map((row) => [row.id, row]));

  const rows = await tx
    .insert(supplierCommitments)
    .values(
      needs.map((need) => {
        const supplierId = bySupplier.has(need.supplierId) ? need.supplierId : null;
        const service = byService.get(need.serviceId ?? '');

        const date =
          need.dayNumber && need.dayNumber >= 1
            ? addDays(departure.startDate, need.dayNumber - 1)
            : null;

        const day = date && date <= departure.endDate ? date : null;

        return {
          orgId: member.orgId,
          departureId: departure.id,
          quotationId: quote.id,
          sourceKey: need.sourceKey,
          supplierId,
          serviceId: supplierId ? service?.id : null,
          title:
            service?.name ||
            need.title ||
            bySupplier.get(need.supplierId) ||
            'FIT supplier service',
          category: service?.category ?? 'other',
          unit: service?.unit ?? 'per_group',
          quantity: need.quantity,
          required: true,
          startDate: day ?? departure.startDate,
          endDate: day ?? departure.endDate,
        };
      }),
    )
    .onConflictDoNothing({
      target: [
        supplierCommitments.orgId,
        supplierCommitments.departureId,
        supplierCommitments.quotationId,
        supplierCommitments.sourceKey,
      ],
    })
    .returning(commitmentColumns);

  await inOrder(rows, (row) =>
    recordCommitment(tx, member, row, {
      action: 'plan',
      requestId: row.id,
      requestHash: contentToken([quote.id, row.sourceKey]),
    }),
  );
};
