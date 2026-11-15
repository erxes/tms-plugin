import { ORPCError } from '@orpc/server';
import { and, asc, eq, getTableColumns, ilike } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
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

const create = writes(PERMISSIONS.resourceManage)
  .input(Fields)
  .output(Resource)
  .handler(async ({ input, context: { tx, member } }) => {
    const [resource] = await tx
      .insert(resources)
      .values({ ...input, orgId: member.orgId })
      .returning(columns);

    return priced(found(resource, 'The resource was not saved'));
  });

const update = writes(PERMISSIONS.resourceManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Resource)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const [resource] = await tx
      .update(resources)
      .set(fields)
      .where(eq(resources.id, id))
      .returning(columns);

    return priced(found(resource, 'No such resource'));
  });

export const resourceProcedures = { list, create, update };
