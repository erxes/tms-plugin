import { ORPCError } from '@orpc/server';
import { and, asc, eq, isNull, or } from 'drizzle-orm';
import { uniqueViolation, withOrg } from '#/db/client.ts';
import { SUPPLIER_COMPANY_INDEX, suppliers } from '#/db/schema/operations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { conflict, skipRefused } from '../shared.ts';
import { companyCopy, resolveCompany } from './company.ts';

const BATCH = 40;

const unlinkedSuppliers = (orgId: string) =>
  withOrg(orgId, (tx) =>
    tx
      .select({
        id: suppliers.id,
        companyId: suppliers.companyId,
        name: suppliers.name,
        email: suppliers.email,
        phone: suppliers.phone,
      })
      .from(suppliers)
      .where(
        and(
          isNull(suppliers.companyDeletedAt),
          or(isNull(suppliers.companyId), isNull(suppliers.syncedAt)),
        ),
      )
      .orderBy(asc(suppliers.createdAt), asc(suppliers.id))
      .limit(BATCH),
  );

type Unlinked = Awaited<ReturnType<typeof unlinkedSuppliers>>[number];

const linkSupplier = async (orgId: string, supplier: Unlinked) => {
  const choice = { companyId: supplier.companyId ?? undefined, name: supplier.name };

  const company = await resolveCompany(orgId, {
    ...choice,
    email: supplier.email,
    phone: supplier.phone,
  }).catch((error: unknown) => {
    if (error instanceof ORPCError && error.status === 400) {
      return resolveCompany(orgId, choice);
    }

    throw error;
  });

  await withOrg(orgId, (tx) =>
    tx.update(suppliers).set(companyCopy(company)).where(eq(suppliers.id, supplier.id)),
  ).catch((error: unknown) => {
    if (uniqueViolation(error) === SUPPLIER_COMPANY_INDEX) {
      throw conflict('Another supplier is this company', {}, { companyId: company.id });
    }

    throw error;
  });

  return 1;
};

export const linkSuppliers = async (orgId: string) => {
  let linked = 0;

  await inOrder(await unlinkedSuppliers(orgId), async (supplier) => {
    linked += await linkSupplier(orgId, supplier).catch(
      skipRefused({ orgId, supplierId: supplier.id }),
    );
  });

  return linked;
};
