import { availableOn, checkChannel } from '../distribution/allocation.ts';
import { compileFilter } from '@erxes/plugin-sdk/filter';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { changedFields } from '#/db/outbox.ts';
import { tours } from '#/db/schema/catalog.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import {
  conflict,
  found,
  Id,
  listQuery,
  Page,
  pageOf,
  searchSql,
  sortedKeyset,
} from '../shared.ts';
import { checkImages } from '../tours/images.ts';
import { keepPublished } from '../tours/revisions.ts';
import { auditOf, DESTINATION, type Kind, loadOf, takenOf, TOUR_CATEGORY } from './kind.ts';
import {
  Place,
  PLACE_SORTABLE,
  PlaceFields,
  placeColumns,
  placeFilter,
  placeSorts,
  termsOf,
} from './model.ts';

/** Each tour using `from` uses `to` instead; a published tour's public words wait for its next publish. */
const renameInTours = async (tx: Tx, kind: Kind, orgId: string, from: string, to: string) => {
  const using = await tx.select({ id: tours.id }).from(tours).where(kind.use.uses(from));

  if (!using.length) return;

  await Promise.all(using.map((tour) => keepPublished(tx, orgId, tour.id)));
  await tx.update(tours).set(kind.use.renamed(from, to)).where(kind.use.uses(from));
};

const listOf = (kind: Kind) => {
  const { table } = kind.use;
  const columns = placeColumns(kind.use);
  const filter = placeFilter(kind.use);
  const sorts = placeSorts(kind.use);

  return reads(PERMISSIONS.view)
    .route({
      summary: `List the organisation's ${kind.noun} records with how many tours use each, searched by name, filtered and sorted, newest first`,
    })
    .input(Page.extend({ ...listQuery(PLACE_SORTABLE), channelId: Id.optional() }))
    .output(z.object({ items: z.array(Place), nextCursor: z.string().nullable() }))
    .handler(async ({ input, context: { tx, member } }) => {
      const page = sortedKeyset(
        table,
        table.id,
        sorts,
        input.sort,
        { keys: [table.createdAt], order: 'desc' },
        input.cursor,
      );

      const rows = await tx
        .select(columns)
        .from(table)
        .where(
          and(
            availableOn(table.channelId, input.channelId),
            searchSql(input.search, table.name, table.description),
            compileFilter(filter, input.filter, { me: member.userId }),
            page.after,
          ),
        )
        .orderBy(...page.orderBy)
        .limit(input.limit + 1);

      return pageOf(rows, input.limit);
    });
};

const getOf = (kind: Kind) =>
  reads(PERMISSIONS.view)
    .route({ summary: `Get one ${kind.noun} with how many tours use it` })
    .input(z.object({ id: Id }))
    .output(Place)
    .handler(async ({ input, context: { tx } }) => loadOf(kind)(tx, input.id));

const createOf = (kind: Kind) =>
  callsCore(PERMISSIONS.tourManage)
    .route({
      summary: `Add a ${kind.noun}: a name no other one has (ignoring case), with a picture and words for the website; writes audit`,
    })
    .input(PlaceFields.partial().required({ name: true }))
    .output(Place)
    .handler(async ({ input, context: { member } }) => {
      if (input.imageId) await checkImages(member.orgId, [input.imageId]);

      return withOrg(member.orgId, async (tx) => {
        await checkChannel(tx, input.channelId);

        const [inserted] = await tx
          .insert(kind.use.table)
          .values({ ...input, orgId: member.orgId, createdBy: member.userId })
          .returning({ id: kind.use.table.id })
          .catch(takenOf(kind));

        const row = await loadOf(kind)(tx, found(inserted, kind.missing).id);

        await auditOf(kind)(tx, member, 'created', row, input);

        return row;
      });
    });

const updateOf = (kind: Kind) =>
  callsCore(PERMISSIONS.tourManage)
    .route({
      summary: `Change a ${kind.noun} or switch it off. A new name replaces the old in every tour at once; a published tour's public words keep the old name until it is published again; writes audit`,
    })
    .input(PlaceFields.partial().extend({ id: Id }))
    .output(Place)
    .handler(async ({ input: { id, ...fields }, context: { member } }) => {
      if (fields.imageId) await checkImages(member.orgId, [fields.imageId]);

      return withOrg(member.orgId, async (tx) => {
        await checkChannel(tx, fields.channelId);

        const before = await loadOf(kind)(tx, id);

        await tx
          .update(kind.use.table)
          .set(fields)
          .where(eq(kind.use.table.id, id))
          .catch(takenOf(kind));

        if (fields.name !== undefined && fields.name !== before.name) {
          await renameInTours(tx, kind, member.orgId, before.name, fields.name);
        }

        const after = await loadOf(kind)(tx, id);
        const kept = termsOf(before);
        const changed = termsOf(after);

        if (changedFields(kept, changed).length) {
          await auditOf(kind)(tx, member, 'updated', after, { before: kept, after: changed });
        }

        return after;
      });
    });

const removeOf = (kind: Kind) =>
  writes(PERMISSIONS.tourManage)
    .route({
      summary: `Delete a ${kind.noun} no tour uses; refused while any tour does; writes audit`,
    })
    .input(z.object({ id: Id }))
    .output(z.object({ id: z.string() }))
    .handler(async ({ input, context: { tx, member } }) => {
      const row = await loadOf(kind)(tx, input.id);

      if (row.tours > 0) {
        throw conflict(
          'Tours using {{name}}: {{count}}. Take it off them, or switch it off instead',
          { count: row.tours, name: row.name },
          { tours: row.tours },
        );
      }

      await tx.delete(kind.use.table).where(eq(kind.use.table.id, row.id));
      await auditOf(kind)(tx, member, 'deleted', row, termsOf(row));

      return { id: row.id };
    });

const placeProcedures = (kind: Kind) => ({
  list: listOf(kind),
  get: getOf(kind),
  create: createOf(kind),
  update: updateOf(kind),
  remove: removeOf(kind),
});

export const destinationProcedures = placeProcedures(DESTINATION);

export const tourCategoryProcedures = placeProcedures(TOUR_CATEGORY);
