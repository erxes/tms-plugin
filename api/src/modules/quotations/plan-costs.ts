import { eq, inArray, sql } from 'drizzle-orm';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { costs, supplierServices } from '#/db/schema/operations.ts';
import { conflict } from '../shared.ts';
import { lineCost } from './money.ts';
import { linesOf, type QuotationRow } from './model.ts';

/** Use only the immutable amounts and rates that were priced on this exact quote. */
export const planQuoteCosts = async (
  tx: Tx,
  member: PluginMember,
  departureId: string,
  quote: QuotationRow,
) => {
  const lines = await linesOf(tx, quote.id);
  const serviceIds = lines.flatMap((line) => (line.serviceId ? [line.serviceId] : []));

  const services = serviceIds.length
    ? await tx
        .select({ id: supplierServices.id, category: supplierServices.category })
        .from(supplierServices)
        .where(inArray(supplierServices.id, serviceIds))
    : [];

  const categories = new Map(services.map((service) => [service.id, service.category]));

  if (
    !lines.length ||
    lines.reduce((sum, line) => sum + (line.costInSelling ?? 0), 0) !== quote.costTotal
  )
    throw conflict('The accepted quotation has incomplete or inconsistent costs');

  await tx.insert(costs).values(
    lines.map((line) => {
      const { exchangeRate, costInSelling, quantity, currency, unitCost } = line;

      if (
        !exchangeRate ||
        Number(exchangeRate) <= 0 ||
        (currency === quote.currency && Number(exchangeRate) !== 1) ||
        costInSelling !==
          lineCost({ quantity, unitCost, currency, sellingCurrency: quote.currency, exchangeRate })
      )
        throw conflict('The accepted quotation has incomplete or inconsistent costs');

      return {
        orgId: member.orgId,
        departureId,
        category: categories.get(line.serviceId ?? '') ?? 'other',
        description: line.description,
        supplierId: line.supplierId,
        serviceId: line.serviceId,
        currency,
        exchangeRate: sql`${exchangeRate}::numeric`,
        plannedRateVerified: true,
        plannedQuantity: sql`${quantity}::numeric`,
        plannedUnitCost: unitCost,
        createdBy: member.userId,
      };
    }),
  );

  return lines;
};

/** A previous plan entered by hand needs review before we can import another set of costs. */
export const hasDepartureCosts = async (tx: Tx, departureId: string) =>
  Boolean(
    (
      await tx
        .select({ id: costs.id })
        .from(costs)
        .where(eq(costs.departureId, departureId))
        .limit(1)
    )[0],
  );
