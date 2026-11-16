import { ORPCError } from '@orpc/server';
import { and, asc, eq, getTableColumns, ilike } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { changedFields, changedSummary, publishEvent } from '#/db/outbox.ts';
import { RESOURCE_STATUSES, RESOURCE_TYPES, resources } from '#/db/schema/operations.ts';
import { reads, writes } from '#/orpc.ts';
import { Currency, escapeLike, found, Id, Money, Name, Short, Tags, Text } from '../shared.ts';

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

const priced = <T extends { costRate: number | null; currency: string | null }>(resource: T) => {
  if (resource.costRate !== null && resource.currency === null)
    throw new ORPCError('BAD_REQUEST', { message: 'A day rate needs a currency' });

  return resource;
};

const list = reads(PERMISSIONS.view)
  .input(
    z.object({
      type: z.enum(RESOURCE_TYPES).optional(),
      status: z.enum(RESOURCE_STATUSES).optional(),
      search: Short.optional(),
    }),
  )
  .output(z.array(Resource))
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select(columns)
      .from(resources)
      .where(
        and(
          input.type ? eq(resources.type, input.type) : undefined,
          input.status ? eq(resources.status, input.status) : undefined,
          input.search ? ilike(resources.name, `%${escapeLike(input.search)}%`) : undefined,
        ),
      )
      .orderBy(asc(resources.type), asc(resources.name))
      .limit(1000),
  );

const loadResource = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(resources).where(eq(resources.id, id)))[0],
    'No such resource',
  );

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Resource)
  .handler(async ({ input, context: { tx } }) => loadResource(tx, input.id));

type ResourceRow = z.infer<typeof Resource>;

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
    const [saved] = await tx
      .insert(resources)
      .values({ ...input, orgId: member.orgId })
      .returning(columns);

    const resource = priced(found(saved, 'The resource was not saved'));

    await announce(tx, member, resource);

    return resource;
  });

const update = writes(PERMISSIONS.resourceManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Resource)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const before = await loadResource(tx, id);

    const [saved] = await tx
      .update(resources)
      .set(fields)
      .where(eq(resources.id, id))
      .returning(columns);

    const resource = priced(found(saved, 'No such resource'));
    const changed = changedFields(before, fields);

    if (changed.length) await announce(tx, member, resource, changed);

    return resource;
  });

export const resourceProcedures = { list, get, create, update };
