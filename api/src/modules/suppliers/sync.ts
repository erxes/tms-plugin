import type { Company } from '@erxes/core-contract';
import { and, asc, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { itineraryDays } from '#/db/schema/catalog.ts';
import { costs, supplierServices, suppliers } from '#/db/schema/operations.ts';
import { dropProperties } from '../properties/properties.ts';
import { companyCopy } from './company.ts';

export const supplierOfCompany = async (tx: Tx, companyId: string) =>
  (
    await tx
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(eq(suppliers.companyId, companyId))
      .limit(1)
  )[0];

export const refreshSupplier = (tx: Tx, company: Company) => {
  const updatedAt = new Date(company.updatedAt);

  return tx
    .update(suppliers)
    .set(companyCopy(company))
    .where(
      and(
        eq(suppliers.companyId, company.id),
        or(isNull(suppliers.syncedAt), lt(suppliers.syncedAt, updatedAt)),
      ),
    );
};

export const mergeSuppliers = async (tx: Tx, keepId: string, mergedIds: string[]) => {
  if (!mergedIds.length) return false;

  const [kept, ...others] = await tx
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(inArray(suppliers.companyId, [keepId, ...mergedIds]))
    .orderBy(asc(suppliers.createdAt), asc(suppliers.id))
    .for('update');

  if (!kept) return false;

  const otherIds = others.map((other) => other.id);

  if (otherIds.length) {
    await tx
      .update(supplierServices)
      .set({ supplierId: kept.id })
      .where(inArray(supplierServices.supplierId, otherIds));
    await tx.update(costs).set({ supplierId: kept.id }).where(inArray(costs.supplierId, otherIds));
    await tx
      .update(itineraryDays)
      .set({ supplierId: kept.id })
      .where(inArray(itineraryDays.supplierId, otherIds));
    await tx.delete(suppliers).where(inArray(suppliers.id, otherIds));
    await dropProperties(tx, 'supplier', otherIds);
  }

  await tx
    .update(suppliers)
    .set({ companyId: keepId, syncedAt: null })
    .where(eq(suppliers.id, kept.id));

  return true;
};

/**
 * Core deleted the company. Its supplier stays, with its own name and contact details; it no
 * longer points at the company, and the link job leaves it. A repeat finds nothing to change.
 */
export const dropCompany = (tx: Tx, companyId: string) =>
  tx
    .update(suppliers)
    .set({ companyId: null, companyDeletedAt: new Date() })
    .where(eq(suppliers.companyId, companyId));
