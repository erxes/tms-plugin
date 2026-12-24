import { availableOn, checkChannel } from '../distribution/allocation.ts';
import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, eq, getTableColumns, inArray, type SQL } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { changedFields, recordAudit } from '#/db/outbox.ts';
import { ADDON_UNITS, addonLibrary } from '#/db/schema/addons.ts';
import { reads, writes } from '#/orpc.ts';
import {
  Currency,
  found,
  Id,
  listQuery,
  Money,
  Name,
  Page,
  pageOf,
  searchSql,
  sortedKeyset,
  Text,
} from '../shared.ts';
import { NameTranslations } from '../translations/names.ts';

const { orgId, ...columns } = getTableColumns(addonLibrary);

export const LibraryAddon = createSelectSchema(addonLibrary, {
  translations: NameTranslations,
}).omit({ orgId: true });

/** The fields the library's filter bar offers. */
export const ADDON_LIBRARY_FILTER = {
  'subject.name': { type: 'text', expr: addonLibrary.name },
  'subject.unit': { type: 'select', expr: addonLibrary.unit },
  'subject.currency': { type: 'text', expr: addonLibrary.currency },
  'subject.price': { type: 'number', expr: addonLibrary.price },
  'subject.active': { type: 'boolean', expr: addonLibrary.active },
  'subject.createdAt': { type: 'date', expr: addonLibrary.createdAt },
  'subject.createdBy': { type: 'member', expr: addonLibrary.createdBy },
} satisfies FilterFields;

export const ADDON_LIBRARY_SORTABLE = ['name', 'price', 'createdAt'] as const;

const SORTS = {
  name: addonLibrary.name,
  price: addonLibrary.price,
  createdAt: addonLibrary.createdAt,
} satisfies Record<(typeof ADDON_LIBRARY_SORTABLE)[number], AnyColumn | SQL>;

const Fields = z.object({
  channelId: Id.nullable(),
  name: Name,
  description: Text,
  translations: NameTranslations,
  unit: z.enum(ADDON_UNITS),
  price: Money,
  currency: Currency,
  active: z.boolean(),
});

type LibraryRow = z.infer<typeof LibraryAddon>;

/** What a member sets on an item, as the audit records it. */
const termsOf = ({
  channelId,
  name,
  description,
  translations,
  unit,
  price,
  currency,
  active,
}: LibraryRow) => ({
  channelId,
  name,
  description,
  translations,
  unit,
  price,
  currency,
  active,
});

export const loadLibraryAddon = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(addonLibrary).where(eq(addonLibrary.id, id)))[0],
    'No such library add-on',
  );

/** The library items `ids` names, each one found. */
export const libraryAddonsOf = async (tx: Tx, ids: string[]) => {
  const rows = await tx.select(columns).from(addonLibrary).where(inArray(addonLibrary.id, ids));

  return ids.map((id) =>
    found(
      rows.find((row) => row.id === id),
      'No such library add-on',
    ),
  );
};

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "List the organisation's library add-ons, searched by name, filtered and sorted, newest first",
  })
  .input(Page.extend({ ...listQuery(ADDON_LIBRARY_SORTABLE), channelId: Id.optional() }))
  .output(z.object({ items: z.array(LibraryAddon), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      addonLibrary,
      addonLibrary.id,
      SORTS,
      input.sort,
      { keys: [addonLibrary.createdAt], order: 'desc' },
      input.cursor,
    );

    const rows = await tx
      .select(columns)
      .from(addonLibrary)
      .where(
        and(
          availableOn(addonLibrary.channelId, input.channelId),
          searchSql(input.search, addonLibrary.name, addonLibrary.description),
          compileFilter(ADDON_LIBRARY_FILTER, input.filter, { me: member.userId }),
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const get = reads(PERMISSIONS.view)
  .route({ summary: 'Get one library add-on' })
  .input(z.object({ id: Id }))
  .output(LibraryAddon)
  .handler(async ({ input, context: { tx } }) => loadLibraryAddon(tx, input.id));

const create = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      'Add an add-on to the library: price in minor units of its currency, per passenger or per booking; writes audit',
  })
  .input(Fields.partial().required({ name: true, price: true, currency: true }))
  .output(LibraryAddon)
  .handler(async ({ input, context: { tx, member } }) => {
    await checkChannel(tx, input.channelId);

    const [saved] = await tx
      .insert(addonLibrary)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(columns);

    const shown = found(saved, 'The library add-on was not saved');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.addon_library.created',
      targetType: 'addon_library',
      targetId: shown.id,
      targetLabel: shown.name,
      changes: input,
    });

    return shown;
  });

const update = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      'Change a library add-on or switch it off; tours that took it keep their own copy; writes audit',
  })
  .input(Fields.partial().extend({ id: Id }))
  .output(LibraryAddon)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    await checkChannel(tx, fields.channelId);

    const before = await loadLibraryAddon(tx, id);

    const [saved] = await tx
      .update(addonLibrary)
      .set(fields)
      .where(eq(addonLibrary.id, id))
      .returning(columns);

    const after = found(saved, 'No such library add-on');
    const kept = termsOf(before);
    const changed = termsOf(after);

    if (changedFields(kept, changed).length) {
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.addon_library.updated',
        targetType: 'addon_library',
        targetId: id,
        targetLabel: after.name,
        changes: { before: kept, after: changed },
      });
    }

    return after;
  });

const remove = writes(PERMISSIONS.tourManage)
  .route({
    summary: 'Delete a library add-on; tours that took it keep their own copy; writes audit',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const addon = await loadLibraryAddon(tx, input.id);

    await tx.delete(addonLibrary).where(eq(addonLibrary.id, addon.id));
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'tms.addon_library.deleted',
      targetType: 'addon_library',
      targetId: addon.id,
      targetLabel: addon.name,
      changes: termsOf(addon),
    });

    return { id: addon.id };
  });

export const addonLibraryProcedures = { list, get, create, update, remove };
