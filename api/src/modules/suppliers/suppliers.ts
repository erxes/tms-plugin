import { and, asc, eq, getTableColumns, ilike } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import {
  COST_CATEGORIES,
  SERVICE_UNITS,
  SUPPLIER_STATUSES,
  supplierServices,
  suppliers,
} from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, Currency, escapeLike, found, Id, Money, Name, Short, Text } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(suppliers);
const { orgId: _serviceOrg, ...serviceColumns } = getTableColumns(supplierServices);

const Supplier = createSelectSchema(suppliers).omit({ orgId: true });
const Service = createSelectSchema(supplierServices).omit({ orgId: true });

const Fields = z.object({
  name: Name,
  type: Short.default(''),
  /** The core company this supplier is, if any. */
  companyId: Id.nullable().default(null),
  contactName: Short.default(''),
  email: z.union([z.email(), z.literal('')]).default(''),
  phone: Short.default(''),
  serviceArea: Short.default(''),
  contractReference: Short.default(''),
  paymentTerms: Short.default(''),
  currency: Currency.nullable().default(null),
  rating: z.int().min(1).max(5).nullable().default(null),
  notes: Text.default(''),
});

const ServiceFields = z.object({
  name: Name,
  category: z.enum(COST_CATEGORIES).default('other'),
  unit: z.enum(SERVICE_UNITS).default('per_person'),
  unitCost: Money,
  currency: Currency,
  capacity: z.int().min(1).max(100_000).nullable().default(null),
  active: z.boolean().default(true),
  notes: Text.default(''),
});

const nameTaken = (name: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'tms_suppliers_org_name_key')
    throw conflict('Another supplier has this name', { name });

  throw error;
};

const list = reads(PERMISSIONS.view)
  .input(z.object({ status: z.enum(SUPPLIER_STATUSES).optional(), search: Short.optional() }))
  .output(z.array(Supplier))
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select(columns)
      .from(suppliers)
      .where(
        and(
          input.status ? eq(suppliers.status, input.status) : undefined,
          input.search ? ilike(suppliers.name, `%${escapeLike(input.search)}%`) : undefined,
        ),
      )
      .orderBy(asc(suppliers.name))
      .limit(1000),
  );

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Supplier.extend({ services: z.array(Service) }))
  .handler(async ({ input, context: { tx } }) => ({
    ...found(
      (await tx.select(columns).from(suppliers).where(eq(suppliers.id, input.id)))[0],
      'No such supplier',
    ),
    services: await tx
      .select(serviceColumns)
      .from(supplierServices)
      .where(eq(supplierServices.supplierId, input.id))
      .orderBy(asc(supplierServices.name)),
  }));

/** New suppliers wait for approval. */
const create = writes(PERMISSIONS.supplierManage)
  .input(Fields)
  .output(Supplier)
  .handler(async ({ input, context: { tx, member } }) => {
    const [supplier] = await tx
      .insert(suppliers)
      .values({ ...input, orgId: member.orgId })
      .returning(columns)
      .catch(nameTaken(input.name));

    return found(supplier, 'The supplier was not saved');
  });

const update = writes(PERMISSIONS.supplierManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Supplier)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const [supplier] = await tx
      .update(suppliers)
      .set(fields)
      .where(eq(suppliers.id, id))
      .returning(columns)
      .catch(nameTaken(fields.name ?? ''));

    return found(supplier, 'No such supplier');
  });

const setStatus = writes(PERMISSIONS.supplierApprove)
  .input(z.object({ id: Id, status: z.enum(SUPPLIER_STATUSES) }))
  .output(Supplier)
  .handler(async ({ input, context: { tx, member } }) => {
    const [supplier] = await tx
      .update(suppliers)
      .set({ status: input.status })
      .where(eq(suppliers.id, input.id))
      .returning(columns);

    const saved = found(supplier, 'No such supplier');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: `tms.supplier.${input.status}`,
      targetType: 'supplier',
      targetId: saved.id,
      targetLabel: saved.name,
    });

    return saved;
  });

const addService = writes(PERMISSIONS.supplierManage)
  .input(ServiceFields.extend({ supplierId: Id }))
  .output(Service)
  .handler(async ({ input, context: { tx, member } }) => {
    found(
      (
        await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(eq(suppliers.id, input.supplierId))
      )[0],
      'No such supplier',
    );

    const [service] = await tx
      .insert(supplierServices)
      .values({ ...input, orgId: member.orgId })
      .returning(serviceColumns);

    return found(service, 'The service was not saved');
  });

/** Planned costs copied the old rate, so changing it never touches them. */
const updateService = writes(PERMISSIONS.supplierManage)
  .input(ServiceFields.partial().extend({ id: Id }))
  .output(Service)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const [service] = await tx
      .update(supplierServices)
      .set(fields)
      .where(eq(supplierServices.id, id))
      .returning(serviceColumns);

    return found(service, 'No such service');
  });

export const supplierProcedures = {
  list,
  get,
  create,
  update,
  setStatus,
  addService,
  updateService,
};
