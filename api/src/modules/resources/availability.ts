import { and, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import {
  AVAILABILITY_KINDS,
  AVAILABILITY_STATUSES,
  OPEN_AVAILABILITY,
  resourceUnavailability as unavailable,
} from '#/db/schema/availability.ts';
import { reads, writes } from '#/orpc.ts';
import { timezoneOf } from '../settings/settings.ts';
import { conflict, found, Id, keyset, Page, pageOf, refuse, Text } from '../shared.ts';
import {
  type AssignmentWindow,
  localInstant,
  LocalTime,
  localWindow,
} from './assignment-window.ts';
import { auditAvailability } from './availability-audit.ts';
import { assignmentClashes, firstUnavailability } from './availability-conflicts.ts';
import { lockResource } from './resource-lock.ts';

const { orgId, ...columns } = getTableColumns(unavailable);
const Record = createSelectSchema(unavailable).omit({ orgId: true });
const Local = z.object({ startsLocal: LocalTime, endsLocal: LocalTime });

const Fields = Local.extend({
  kind: z.enum(AVAILABILITY_KINDS),
  status: z.enum(OPEN_AVAILABILITY).default('active'),
  description: Text.default(''),
});

const view = PERMISSIONS.view;
const manage = PERMISSIONS.resourceManage;

const load = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(unavailable).where(eq(unavailable.id, id)))[0],
    'No such unavailability',
  );

const windowOf = (
  fields: Partial<z.infer<typeof Local>>,
  timezone: string,
  prior?: AssignmentWindow,
) => {
  const saved = prior ? localWindow(prior, timezone) : null;

  const startsAt =
    fields.startsLocal && fields.startsLocal !== saved?.startsLocal
      ? localInstant(fields.startsLocal, timezone)
      : prior?.startsAt;

  const endsAt =
    fields.endsLocal && fields.endsLocal !== saved?.endsLocal
      ? localInstant(fields.endsLocal, timezone)
      : prior?.endsAt;

  if (!startsAt || !endsAt || startsAt >= endsAt)
    throw refuse('BAD_REQUEST', 'Unavailability must end after it starts.');

  return { startsAt, endsAt };
};

const checkWindow = async (
  tx: Tx,
  resourceId: string,
  window: AssignmentWindow,
  status: z.infer<typeof Record>['status'],
  exceptId?: string,
) => {
  if (status !== 'active' && status !== 'pending_resolution') return;

  const other = await firstUnavailability(tx, resourceId, window, exceptId);

  if (other)
    throw conflict(
      'This resource already has overlapping unavailability.',
      {},
      { unavailabilityId: other.id },
    );

  if (status === 'active') {
    const [clash] = await assignmentClashes(tx, resourceId, window).limit(1);

    if (clash)
      throw conflict(
        'Resolve the assignment on {{code}} before activating unavailability.',
        { code: clash.departureCode },
        { departureId: clash.departureId, assignmentId: clash.id },
      );
  }
};

const list = reads(view)
  .route({ summary: 'List resource unavailability in the organisation time zone, newest first' })
  .input(Page.extend({ resourceId: Id }))
  .output(
    z.object({
      items: z.array(Record.extend(Local.shape)),
      timezone: z.string(),
      nextCursor: z.string().nullable(),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const page = keyset(unavailable, unavailable.id, [unavailable.createdAt], 'desc', input.cursor);
    const timezone = await timezoneOf(tx);

    const rows = await tx
      .select(columns)
      .from(unavailable)
      .where(and(eq(unavailable.resourceId, input.resourceId), page.after))
      .orderBy(...page.orderBy)
      .limit(input.limit + 1);

    return {
      timezone,
      ...pageOf(
        rows.map((row) => ({
          ...row,
          ...localWindow(row, timezone),
          description: member.can(manage) ? row.description : '',
        })),
        input.limit,
      ),
    };
  });

const create = writes(manage, view)
  .route({ summary: 'Record an active blackout, pending resolution or advisory for a resource' })
  .input(Fields.extend({ resourceId: Id }))
  .output(Record)
  .handler(async ({ input: { startsLocal, endsLocal, ...input }, context: { tx, member } }) => {
    const resource = await lockResource(tx, input.resourceId);
    const window = windowOf({ startsLocal, endsLocal }, await timezoneOf(tx));

    await checkWindow(tx, resource.id, window, input.status);

    const [row] = await tx
      .insert(unavailable)
      .values({
        ...input,
        ...window,
        orgId: member.orgId,
        createdBy: member.userId,
        updatedBy: member.userId,
      })
      .returning(columns);

    const saved = found(row, 'Unavailability was not saved');

    await auditAvailability(tx, member, resource.name, saved);

    return saved;
  });

const update = writes(manage, view)
  .route({
    summary: 'Edit, activate, cancel or resolve resource unavailability with a version check',
  })
  .input(
    Fields.partial().extend({
      id: Id,
      expectedVersion: z.int().positive(),
      status: z.enum(AVAILABILITY_STATUSES).optional(),
    }),
  )
  .output(Record)
  .handler(
    async ({
      input: { id, expectedVersion, startsLocal, endsLocal, ...fields },
      context: { tx, member },
    }) => {
      const original = await load(tx, id);
      const resource = await lockResource(tx, original.resourceId);
      const current = await load(tx, id);

      if (current.version !== expectedVersion)
        throw conflict('This unavailability changed. Reload before saving.');

      if (current.status === 'cancelled' || current.status === 'resolved')
        throw conflict('Closed unavailability stays in the resource history.');

      const window = windowOf({ startsLocal, endsLocal }, await timezoneOf(tx), current);

      await checkWindow(tx, resource.id, window, fields.status ?? current.status, id);

      const [row] = await tx
        .update(unavailable)
        .set({
          ...fields,
          ...window,
          version: current.version + 1,
          updatedBy: member.userId,
        })
        .where(eq(unavailable.id, id))
        .returning(columns);

      const saved = found(row, 'No such unavailability');

      await auditAvailability(tx, member, resource.name, saved, current);

      return saved;
    },
  );

const conflicts = reads(view)
  .route({ summary: 'Inspect up to 100 live assignment clashes for a recorded period' })
  .input(z.object({ id: Id }))
  .output(
    z.object({
      items: z.array(Local.extend({ id: Id, departureId: Id, departureCode: z.string() })),
      hasMore: z.boolean(),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const row = await load(tx, input.id);
    const zone = await timezoneOf(tx);
    const clashes = await assignmentClashes(tx, row.resourceId, row).limit(101);

    return {
      items: clashes.slice(0, 100).map((clash) => ({ ...clash, ...localWindow(clash, zone) })),
      hasMore: clashes.length > 100,
    };
  });

export const availabilityProcedures = { list, create, update, conflicts };
