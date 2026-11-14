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
  userId: Id.nullable().default(null),
  capacity: z.int().min(1).max(1000).nullable().default(null),
  skills: Tags.default([]),
  languages: Tags.default([]),
  license: Short.default(''),
  costRate: Money.nullable().default(null),
  currency: Currency.nullable().default(null),
  status: z.enum(RESOURCE_STATUSES).default('active'),
  notes: Text.default(''),
});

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

    return found(resource, 'The resource was not saved');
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

    return found(resource, 'No such resource');
  });

export const resourceProcedures = { list, create, update };
