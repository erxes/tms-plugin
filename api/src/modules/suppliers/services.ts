import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { PluginMember } from '@erxes/plugin-sdk';
import { PERMISSIONS } from '#/core.ts';
import {
  COST_CATEGORIES,
  SERVICE_UNITS,
  supplierServices,
  suppliers,
} from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { assertMay, Currency, found, Id, Money, Name, Text } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(supplierServices);

export const serviceColumns = columns;

export const Service = createSelectSchema(supplierServices)
  .omit({ orgId: true })
  .extend({ unitCost: Money.nullable() });

const ServiceFields = z.object({
  name: Name,
  category: z.enum(COST_CATEGORIES).optional(),
  unit: z.enum(SERVICE_UNITS).optional(),
  unitCost: Money,
  currency: Currency,
  capacity: z.int().min(1).max(100_000).nullable().optional(),
  active: z.boolean().optional(),
  notes: Text.optional(),
});

type ServiceRow = Omit<typeof supplierServices.$inferSelect, 'orgId'>;

const CONTRACT = PERMISSIONS.supplierContract;

export const shownService = (member: PluginMember) => (service: ServiceRow) =>
  member.can(CONTRACT) ? service : { ...service, unitCost: null };

const getService = reads(PERMISSIONS.view)
  .route({ summary: 'One supplier service; its rate shows only to members who may see contracts' })
  .input(z.object({ id: Id }))
  .output(Service)
  .handler(async ({ input, context: { tx, member } }) => {
    const [service] = await tx
      .select(serviceColumns)
      .from(supplierServices)
      .where(eq(supplierServices.id, input.id));

    return shownService(member)(found(service, 'No such service'));
  });

const addService = writes(PERMISSIONS.supplierManage)
  .route({ summary: 'Add a service to a supplier, with its unit cost in minor units and currency' })
  .input(ServiceFields.extend({ supplierId: Id }))
  .output(Service)
  .handler(async ({ input, context: { tx, member } }) => {
    assertMay(member, CONTRACT, true, 'a service rate');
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
  .route({
    summary:
      'Change a supplier service or its unit cost (minor units); costs already planned keep the old rate',
  })
  .input(ServiceFields.partial().extend({ id: Id }))
  .output(Service)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    assertMay(member, CONTRACT, fields.unitCost !== undefined, 'a service rate');

    // The table has no updatedAt to bump, so an edit that sends nothing only reads.
    const [service] = Object.keys(fields).length
      ? await tx
          .update(supplierServices)
          .set(fields)
          .where(eq(supplierServices.id, id))
          .returning(serviceColumns)
      : await tx.select(serviceColumns).from(supplierServices).where(eq(supplierServices.id, id));

    return shownService(member)(found(service, 'No such service'));
  });

export const serviceProcedures = { getService, addService, updateService };
