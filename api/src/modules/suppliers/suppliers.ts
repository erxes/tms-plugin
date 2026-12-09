import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, asc, eq, getTableColumns, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation, withOrg } from '#/db/client.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { changedFields, publishEvent, recordAudit } from '#/db/outbox.ts';
import {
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
  Name,
  Page,
  pageOf,
  searchSql,
  Short,
  sortedKeyset,
  Text,
} from '../shared.ts';
import { checkNewValues, NewValues, storeNew } from '../properties/properties.ts';
import { type CompanyChoice, companyCopy, resolveCompany } from './company.ts';
import { Service, serviceColumns, serviceProcedures, shownService } from './services.ts';
import { say, sayChanged } from '#/sentences.ts';

const { orgId, syncedAt, ...columns } = getTableColumns(suppliers);

const Supplier = createSelectSchema(suppliers).omit({ orgId: true, syncedAt: true });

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

const CONTRACT = PERMISSIONS.supplierContract;

const shown = (member: PluginMember) => (supplier: SupplierRow) =>
  member.can(CONTRACT) ? supplier : { ...supplier, contractReference: '', paymentTerms: '' };

const STATUS_SENTENCES = {
  pending: 'supplierPending',
  approved: 'supplierApproved',
  inactive: 'supplierDeactivated',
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
  .route({
    summary:
      'List suppliers by status or core company, searched by name or contact, filtered and sorted, a page at a time',
  })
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
  .route({
    summary:
      'Get one supplier with its services; contract terms and rates show only to members who may see contracts',
  })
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
  .route({
    summary:
      'Add a supplier pending approval, from a core company or by name, which creates a core company',
  })
  .input(NewSupplier.extend({ values: NewValues.default({}) }))
  .output(Supplier)
  .handler(
    async ({
      input: { companyId, name, email, phone, values: patch, ...own },
      context: { member },
    }) => {
      const choice = { companyId, name, email, phone };

      assertMay(member, CONTRACT, Boolean(own.contractReference || own.paymentTerms), 'a contract');

      await assertNotSupplier(member.orgId, choice);

      const values = await checkNewValues(member, 'supplier', patch);

      const company = await resolveCompany(member.orgId, choice);

      return withOrg(member.orgId, async (tx) => {
        const [supplier] = await tx
          .insert(suppliers)
          .values({ ...own, ...companyCopy(company), orgId: member.orgId })
          .returning(columns)
          .catch(alreadySupplier);

        const saved = found(supplier, 'The supplier was not saved');

        await announce(
          tx,
          member,
          saved,
          'tms.supplier.created',
          say('supplierAdded', { supplier: saved.name }),
        );
        await storeNew(tx, member, 'supplier', saved.id, values);

        return shown(member)(saved);
      });
    },
  );

const update = writes(PERMISSIONS.supplierManage)
  .route({
    summary:
      "Change a supplier's type, contact, service area, contract terms, currency, rating (1 to 5) or notes",
  })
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
      await announce(tx, member, saved, 'tms.supplier.updated', sayChanged(changed, saved.name));
    }

    return shown(member)(saved);
  });

const setStatus = writes(PERMISSIONS.supplierApprove)
  .route({ summary: 'Approve, deactivate or send a supplier back to pending, and write audit' })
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
      say(STATUS_SENTENCES[saved.status], { supplier: saved.name }),
    );

    return shown(member)(saved);
  });

export const supplierProcedures = {
  list,
  get,
  create,
  update,
  setStatus,
  ...serviceProcedures,
};
