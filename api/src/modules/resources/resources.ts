import { compileFilter, type FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, and, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { changedFields, publishEvent } from '#/db/outbox.ts';
import {
  PERSON_RESOURCE_TYPES,
  RESOURCE_MEMBER_INDEX,
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  resources,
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
  refuse,
  searchSql,
  Short,
  sortedKeyset,
  Tags,
  Text,
} from '../shared.ts';
import { say, sayChanged } from '#/sentences.ts';
import { checkNewValues, NewValues, storeNew } from '../properties/properties.ts';

const { orgId, ...columns } = getTableColumns(resources);

export const Resource = createSelectSchema(resources).omit({ orgId: true });

const Fields = z.object({
  type: z.enum(RESOURCE_TYPES),
  name: Name,
  /** The core team member this person is, if any. */
  userId: Id.nullable().optional(),
  capacity: z.int().min(1).max(1000).nullable().optional(),
  skills: Tags.optional(),
  languages: Tags.optional(),
  license: Short.optional(),
  costRate: Money.nullable().optional(),
  currency: Currency.nullable().optional(),
  status: z.enum(RESOURCE_STATUSES).optional(),
  notes: Text.optional(),
});

type Checked = {
  type: (typeof RESOURCE_TYPES)[number];
  userId: string | null;
  costRate: number | null;
  currency: string | null;
};

const PEOPLE = new Set<string>(PERSON_RESOURCE_TYPES);

const checked = <T extends Checked>(resource: T) => {
  if (resource.costRate !== null && resource.currency === null)
    throw refuse('BAD_REQUEST', 'A day rate needs a currency');

  if (resource.userId !== null && !PEOPLE.has(resource.type))
    throw refuse('BAD_REQUEST', 'Only a guide, driver or staff resource can be a team member');

  return resource;
};

type ResourceRow = z.infer<typeof Resource>;

const shown = (member: PluginMember) => (resource: ResourceRow) =>
  member.can(PERMISSIONS.costView) ? resource : { ...resource, costRate: null };

const memberTaken = (userId: string | null | undefined) => (error: unknown) => {
  if (uniqueViolation(error) === RESOURCE_MEMBER_INDEX) {
    throw conflict('This team member is already another resource', {}, { userId });
  }

  throw error;
};

export const RESOURCE_FILTER = {
  'subject.name': { type: 'text', expr: resources.name },
  'subject.type': { type: 'select', expr: resources.type },
  'subject.status': { type: 'select', expr: resources.status },
  'subject.userId': { type: 'member', expr: resources.userId },
  'subject.languages': { type: 'text', expr: resources.languages, array: true },
  'subject.skills': { type: 'text', expr: resources.skills, array: true },
  'subject.capacity': { type: 'number', expr: resources.capacity },
} satisfies FilterFields;

export const RESOURCE_SORTABLE = ['name', 'type', 'status'] as const;

const RESOURCE_SORTS = {
  name: resources.name,
  type: resources.type,
  status: resources.status,
} satisfies Record<(typeof RESOURCE_SORTABLE)[number], AnyColumn>;

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      'List guides, drivers, vehicles and other resources by type and status, searched, filtered and sorted, a page at a time',
  })
  .input(
    Page.extend({
      ...listQuery(RESOURCE_SORTABLE),
      type: z.enum(RESOURCE_TYPES).optional(),
      status: z.enum(RESOURCE_STATUSES).optional(),
    }),
  )
  .output(z.object({ items: z.array(Resource), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = sortedKeyset(
      resources,
      resources.id,
      RESOURCE_SORTS,
      input.sort,
      { keys: [resources.type, resources.name], order: 'asc' },
      input.cursor,
    );

    const rows = await tx
      .select(columns)
      .from(resources)
      .where(
        and(
          searchSql(input.search, resources.name),
          compileFilter(RESOURCE_FILTER, input.filter, { me: member.userId }),
          input.type ? eq(resources.type, input.type) : undefined,
          input.status ? eq(resources.status, input.status) : undefined,
          page.after,
        ),
      )
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return pageOf(rows.map(shown(member)), input.limit);
  });

const loadResource = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(resources).where(eq(resources.id, id)))[0],
    'No such resource',
  );

const get = reads(PERMISSIONS.view)
  .route({
    summary: 'Get one resource by id; its day rate shows only to members who may view costs',
  })
  .input(z.object({ id: Id }))
  .output(Resource)
  .handler(async ({ input, context: { tx, member } }) =>
    shown(member)(await loadResource(tx, input.id)),
  );

const announce = (tx: Tx, member: PluginMember, resource: ResourceRow, changed?: string[]) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type: changed ? 'tms.resource.updated' : 'tms.resource.created',
    entityType: 'resource',
    entityId: resource.id,
    payload: { resourceId: resource.id, type: resource.type, name: resource.name, changed },
    summary: changed
      ? sayChanged(changed, resource.name)
      : say('resourceAdded', { resource: resource.name }),
    actorUserId: member.userId,
  });

const create = callsCore(PERMISSIONS.resourceManage)
  .route({
    summary:
      'Add a resource, optionally linked to a core team member, with a day rate in minor units',
  })
  .input(Fields.extend({ values: NewValues.default({}) }))
  .output(Resource)
  .handler(async ({ input: { values: patch, ...input }, context: { member } }) => {
    assertMay(member, PERMISSIONS.costView, input.costRate != null, 'a day rate');

    const values = await checkNewValues(member, 'resource', patch);

    return withOrg(member.orgId, async (tx) => {
      const [saved] = await tx
        .insert(resources)
        .values({ ...input, orgId: member.orgId })
        .returning(columns)
        .catch(memberTaken(input.userId));

      const resource = checked(found(saved, 'The resource was not saved'));

      await announce(tx, member, resource);
      await storeNew(tx, member, 'resource', resource.id, values);

      return shown(member)(resource);
    });
  });

const update = writes(PERMISSIONS.resourceManage)
  .route({ summary: "Change a resource's details, status, team member or day rate (minor units)" })
  .input(Fields.partial().extend({ id: Id }))
  .output(Resource)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    assertMay(member, PERMISSIONS.costView, fields.costRate !== undefined, 'a day rate');

    const before = await loadResource(tx, id);

    const [saved] = await tx
      .update(resources)
      .set(fields)
      .where(eq(resources.id, id))
      .returning(columns)
      .catch(memberTaken(fields.userId));

    const resource = checked(found(saved, 'No such resource'));
    const changed = changedFields(before, fields);

    if (changed.length) await announce(tx, member, resource, changed);

    return shown(member)(resource);
  });

export const resourceProcedures = { list, get, create, update };
