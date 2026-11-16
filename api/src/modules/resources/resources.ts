import { ORPCError } from '@orpc/server';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { changedFields, changedSummary, publishEvent } from '#/db/outbox.ts';
import {
  PERSON_RESOURCE_TYPES,
  RESOURCE_MEMBER_INDEX,
  RESOURCE_STATUSES,
  RESOURCE_TYPES,
  resources,
} from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { filterSql, type ListFields, ListQuery, searchSql } from '../listFilter.ts';
import {
  assertMay,
  conflict,
  Currency,
  found,
  Id,
  keyset,
  Money,
  Name,
  Page,
  pageOf,
  Short,
  Tags,
  Text,
} from '../shared.ts';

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
    throw new ORPCError('BAD_REQUEST', { message: 'A day rate needs a currency' });

  if (resource.userId !== null && !PEOPLE.has(resource.type))
    throw new ORPCError('BAD_REQUEST', {
      message: 'Only a guide, driver or staff resource can be a team member',
    });

  return resource;
};

type ResourceRow = z.infer<typeof Resource>;

const shown = (member: PluginMember) => (resource: ResourceRow) =>
  member.can(PERMISSIONS.costView) ? resource : { ...resource, costRate: null };

const memberTaken = (userId: string | null | undefined) => (error: unknown) => {
  if (uniqueViolation(error) === RESOURCE_MEMBER_INDEX) {
    throw conflict('This team member is already another resource', { userId });
  }

  throw error;
};

export const RESOURCE_FILTER = {
  'subject.name': { type: 'text', on: resources.name },
  'subject.type': { type: 'select', on: resources.type },
  'subject.status': { type: 'select', on: resources.status },
  'subject.userId': { type: 'member', on: resources.userId },
  'subject.languages': { type: 'text', on: sql`array_to_string(${resources.languages}, ', ')` },
  'subject.skills': { type: 'text', on: sql`array_to_string(${resources.skills}, ', ')` },
  'subject.capacity': { type: 'number', on: resources.capacity },
} satisfies ListFields;

const list = reads(PERMISSIONS.view)
  .input(
    Page.extend({
      ...ListQuery,
      type: z.enum(RESOURCE_TYPES).optional(),
      status: z.enum(RESOURCE_STATUSES).optional(),
    }),
  )
  .output(z.object({ items: z.array(Resource), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const page = keyset(
      resources,
      resources.id,
      [resources.type, resources.name],
      'asc',
      input.cursor,
    );

    const rows = await tx
      .select(columns)
      .from(resources)
      .where(
        and(
          searchSql(input.search, resources.name),
          filterSql('Resources', RESOURCE_FILTER, input.filter, member),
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
    summary: changed ? changedSummary(changed, resource.name) : `Added ${resource.name}`,
    actorUserId: member.userId,
  });

const create = writes(PERMISSIONS.resourceManage)
  .input(Fields)
  .output(Resource)
  .handler(async ({ input, context: { tx, member } }) => {
    assertMay(member, PERMISSIONS.costView, input.costRate != null, 'a day rate');

    const [saved] = await tx
      .insert(resources)
      .values({ ...input, orgId: member.orgId })
      .returning(columns)
      .catch(memberTaken(input.userId));

    const resource = checked(found(saved, 'The resource was not saved'));

    await announce(tx, member, resource);

    return shown(member)(resource);
  });

const update = writes(PERMISSIONS.resourceManage)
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
