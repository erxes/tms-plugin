import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { suppliers, supplierServices } from '#/db/schema/operations.ts';
import { QUOTATION_LINE_KINDS, quotationLines } from '#/db/schema/sales.ts';
import { writes } from '#/orpc.ts';
import { assertMay, conflict, Currency, Id, Money, Short } from '../shared.ts';
import { loadDraft, retotal } from './drafts.ts';
import { Quotation, type QuotationRow, quotationView } from './model.ts';
import { DecimalQuantity, ExchangeRate, lineCost } from './money.ts';

const LineInput = z.object({
  kind: z.enum(QUOTATION_LINE_KINDS),
  supplierId: Id.nullable().default(null),
  /** A supplier service: its supplier, and its rate and currency unless given. */
  serviceId: Id.nullable().default(null),
  dayNumber: z.int().min(1).max(365).nullable().default(null),
  description: Short.default(''),
  quantity: DecimalQuantity,
  unitCost: Money.optional(),
  currency: Currency.optional(),
  /** Selling currency per unit of the line's currency; needed when the currencies differ. */
  exchangeRate: ExchangeRate.optional(),
});

type LineInput = z.infer<typeof LineInput>;

const servicesOf = async (tx: Tx, lines: LineInput[]) => {
  const ids = lines.map((line) => line.serviceId).filter((id): id is string => id !== null);

  if (!ids.length) return new Map<string, typeof supplierServices.$inferSelect>();

  const rows = await tx.select().from(supplierServices).where(inArray(supplierServices.id, ids));

  return new Map(rows.map((row) => [row.id, row]));
};

/** Every supplier a line names must exist here and be approved, as for departure costs. */
const checkSuppliers = async (tx: Tx, ids: string[]) => {
  if (!ids.length) return;

  const rows = await tx
    .select({ id: suppliers.id, status: suppliers.status })
    .from(suppliers)
    .where(inArray(suppliers.id, [...new Set(ids)]));

  if (rows.length !== new Set(ids).size || rows.some((row) => row.status !== 'approved')) {
    throw conflict('Only an approved supplier can be costed');
  }
};

/** A line as it is stored: its supplier, amounts and rate settled, and its selling cost. */
const lineOf = (
  member: PluginMember,
  quotation: Pick<QuotationRow, 'currency'>,
  services: Awaited<ReturnType<typeof servicesOf>>,
) =>
  function settle(line: LineInput, position: number) {
    const service = line.serviceId ? services.get(line.serviceId) : undefined;

    if (line.serviceId && !service) throw conflict('No such service');

    assertMay(
      member,
      PERMISSIONS.supplierContract,
      line.unitCost === undefined && service !== undefined,
      "a line at the service's rate",
    );

    const unitCost = line.unitCost ?? service?.unitCost;
    const currency = line.currency ?? service?.currency;
    const supplierId = service?.supplierId ?? line.supplierId;

    if (unitCost === undefined || unitCost === null || !currency) {
      throw conflict('Line {{n}}: give a unit cost and currency, or pick a service', {
        n: position + 1,
      });
    }

    if (line.kind === 'supplier' && !supplierId) {
      throw conflict('Line {{n}}: a supplier line names its supplier', { n: position + 1 });
    }

    // Another currency needs a rate typed in; without one the line waits, and issuing refuses.
    const exchangeRate = currency === quotation.currency ? '1' : (line.exchangeRate ?? null);

    return {
      orgId: member.orgId,
      position,
      kind: line.kind,
      supplierId,
      serviceId: service?.id ?? null,
      dayNumber: line.dayNumber,
      description: line.description || service?.name || '',
      quantity: line.quantity,
      unitCost,
      currency,
      exchangeRate,
      costInSelling:
        exchangeRate === null
          ? null
          : lineCost({
              quantity: line.quantity,
              unitCost,
              exchangeRate,
              currency,
              sellingCurrency: quotation.currency,
            }),
    };
  };

/** Replaces a draft's cost lines with these, in this order, and prices it again. */
const saveLines = writes(PERMISSIONS.quotationManage)
  .route({
    summary:
      "Replace a draft quotation's supplier and other cost lines, in order, and price it again",
  })
  .input(z.object({ id: Id, lines: z.array(LineInput).max(300) }))
  .output(Quotation)
  .handler(async ({ input, context: { tx, member } }) => {
    const draft = await loadDraft(tx, input.id);
    const services = await servicesOf(tx, input.lines);
    const lines = input.lines.map(lineOf(member, draft, services));

    await checkSuppliers(
      tx,
      lines.map((line) => line.supplierId).filter((id): id is string => Boolean(id)),
    );

    await tx.delete(quotationLines).where(eq(quotationLines.quotationId, draft.id));

    if (lines.length) {
      await tx
        .insert(quotationLines)
        .values(lines.map((line) => ({ ...line, quotationId: draft.id })));
    }

    return quotationView(tx, member, await retotal(tx, draft));
  });

export const quotationLineProcedures = { saveLines };
