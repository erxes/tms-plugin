import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, asc, eq, getTableColumns, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation, withOrg } from '#/db/client.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { changedFields, changedSummary, publishEvent, recordAudit } from '#/db/outbox.ts';
import {
  COST_CATEGORIES,
  SERVICE_UNITS,
  SUPPLIER_COMPANY_INDEX,
  SUPPLIER_STATUSES,
  supplierServices,
  suppliers,
} from '#/db/schema/operations.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import {
  assertMay,
  conflict,
  Currency,
  found,
  Id,
  listQuery,
  Money,
  Name,
  Page,
  pageOf,
  searchSql,
  Short,
  sortedKeyset,
  Text,
} from '../shared.ts';
import { type CompanyChoice, companyCopy, resolveCompany } from './company.ts';

const { orgId, syncedAt, ...columns } = getTableColumns(suppliers);
const { orgId: _serviceOrg, ...serviceColumns } = getTableColumns(supplierServices);

const Supplier = createSelectSchema(suppliers).omit({ orgId: true, syncedAt: true });

const Service = createSelectSchema(supplierServices)
  .omit({ orgId: true })
  .extend({ unitCost: Money.nullable() });

const Fields = z.object({
  type: Short.optional(),
  contactName: Short.optional(),
  serviceArea: Short.optional(),
  contractReference: Short.optional(),
  paymentTerms: Short.optional(),
  currency: Currency.nullable().optional(),
  rating: z.int().min(1).max(5).nullable().optional(),
  notes: Text.optional(),
});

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

const NewSupplier = Fields.extend({
  companyId: Id.optional(),
  name: Name.optional(),
  email: z.union([z.email(), z.literal('')]).optional(),
  phone: Short.optional(),
}).refine((input) => input.companyId || input.name, 'Pick a company or type its name');

const ALREADY = 'This company is already a supplier';

const alreadySupplier = (error: unknown) => {
  if (uniqueViolation(error) === SUPPLIER_COMPANY_INDEX) throw conflict(ALREADY);

  throw error;
};

const assertNotSupplier = (orgOf: string, choice: CompanyChoice) =>
  withOrg(orgOf, async (tx) => {
    const [known] = await tx
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(
        or(
          choice.companyId ? eq(suppliers.companyId, choice.companyId) : undefined,
          choice.name ? sql`lower(${suppliers.name}) = lower(${choice.name.trim()})` : undefined,
        ),
      )
      .limit(1);

    if (known) throw conflict(ALREADY, {}, { supplierId: known.id });
  });

type SupplierRow = z.infer<typeof Supplier>;

type ServiceRow = Omit<typeof supplierServices.$inferSelect, 'orgId'>;

const CONTRACT = PERMISSIONS.supplierContract;

const shown = (member: PluginMember) => (supplier: SupplierRow) =>
  member.can(CONTRACT) ? supplier : { ...supplier, contractReference: '', paymentTerms: '' };

const shownService = (member: PluginMember) => (service: ServiceRow) =>
  member.can(CONTRACT) ? service : { ...service, unitCost: null };

const STATUS_WORDS = {
  pending: 'Sent back for approval:',
  approved: 'Approved',
  inactive: 'Deactivated',
} as const;

const announce = (
  tx: Tx,
  member: PluginMember,
  supplier: SupplierRow,
  type: 'tms.supplier.created' | 'tms.supplier.updated' | 'tms.supplier.status_changed',
  summary: string,
) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type,
    entityType: 'supplier',
    entityId: supplier.id,
    companyId: supplier.companyId,
    payload: { supplierId: supplier.id, companyId: supplier.companyId, status: supplier.status },
    summary,
    actorUserId: member.userId,
  });

const loadSupplier = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(suppliers).where(eq(suppliers.id, id)))[0],
    'No such supplier',
  );

export const SUPPLIER_FILTER = {
  'subject.name': { type: 'text', expr: suppliers.name },
  'subject.companyId': { type: 'company', expr: suppliers.companyId, label: 'Company' },
  'subject.type': { type: 'text', expr: suppliers.type },
  'subject.status': { type: 'select', expr: suppliers.status },
  'subject.serviceArea': { type: 'text', expr: suppliers.serviceArea },
  'subject.contactName': { type: 'text', expr: suppliers.contactName },
  'subject.rating': { type: 'number', expr: suppliers.rating },
} satisfies FilterFields;

export const SUPPLIER_SORTABLE = ['name', 'type', 'area'] as const;

const SUPPLIER_SORTS = {
  name: suppliers.name,
  type: suppliers.type,
  area: suppliers.serviceArea,
} satisfies Record<(typeof SUPPLIER_SORTABLE)[number], AnyColumn>;

const list = reads(PERMISSIONS.view)
  .input(
    Page.extend({
      ...listQuery(SUPPLIER_SORTABLE),
      status: z.enum(SUPPLIER_STATUSES).optional(),
      companyId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Supplier), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      suppliers,
      suppliers.id,
      SUPPLIER_SORTS,
      input.sort,
      { keys: [suppliers.name], order: 'asc' },
      input.cursor,
    );

    const rows = await tx
      .select(columns)
      .from(suppliers)
      .where(
        and(
          searchSql(input.search, suppliers.name, suppliers.contactName),
          compileFilter(SUPPLIER_FILTER, input.filter, { me: member.userId }),
          input.status ? eq(suppliers.status, input.status) : undefined,
          input.companyId ? eq(suppliers.companyId, input.companyId) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows.map(shown(member)), input.limit);
  });

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Supplier.extend({ services: z.array(Service) }))
  .handler(async ({ input, context: { tx, member } }) => ({
    ...shown(member)(await loadSupplier(tx, input.id)),
    services: (
      await tx
        .select(serviceColumns)
        .from(supplierServices)
        .where(eq(supplierServices.supplierId, input.id))
        .orderBy(asc(supplierServices.name))
    ).map(shownService(member)),
  }));

/** New suppliers wait for approval. */
const create = callsCore(PERMISSIONS.supplierManage)
  .input(NewSupplier)
  .output(Supplier)
  .handler(async ({ input: { companyId, name, email, phone, ...own }, context: { member } }) => {
    const choice = { companyId, name, email, phone };

    assertMay(member, CONTRACT, Boolean(own.contractReference || own.paymentTerms), 'a contract');

    await assertNotSupplier(member.orgId, choice);

    const company = await resolveCompany(member.orgId, choice);

    return withOrg(member.orgId, async (tx) => {
      const [supplier] = await tx
        .insert(suppliers)
        .values({ ...own, ...companyCopy(company), orgId: member.orgId })
        .returning(columns)
        .catch(alreadySupplier);

      const saved = found(supplier, 'The supplier was not saved');

      await announce(tx, member, saved, 'tms.supplier.created', `Added supplier ${saved.name}`);

      return shown(member)(saved);
    });
  });

const update = writes(PERMISSIONS.supplierManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Supplier)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    assertMay(
      member,
      CONTRACT,
      fields.contractReference !== undefined || fields.paymentTerms !== undefined,
      'a contract',
    );

    const before = await loadSupplier(tx, id);

    const [supplier] = await tx
      .update(suppliers)
      .set(fields)
      .where(eq(suppliers.id, id))
      .returning(columns);

    const saved = found(supplier, 'No such supplier');
    const changed = changedFields(before, fields);

    if (changed.length) {
      await announce(
        tx,
        member,
        saved,
        'tms.supplier.updated',
        changedSummary(changed, saved.name),
      );
    }

    return shown(member)(saved);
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
    await announce(
      tx,
      member,
      saved,
      'tms.supplier.status_changed',
      `${STATUS_WORDS[saved.status]} ${saved.name}`,
    );

    return shown(member)(saved);
  });

const addService = writes(PERMISSIONS.supplierManage)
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

export const supplierProcedures = {
  list,
  get,
  create,
  update,
  setStatus,
  addService,
  updateService,
};
