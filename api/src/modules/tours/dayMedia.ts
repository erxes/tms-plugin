import { and, asc, eq, getTableColumns, max } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { assertFitItinerary } from './private-content.ts';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { itineraries } from '#/db/schema/catalog.ts';
import { itineraryDayMedia } from '#/db/schema/content.ts';
import { inOrder } from '#/lib/sequence.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { conflict, found, Id } from '../shared.ts';
import { onceIn, pictureOf, PictureWords, Released, stillUsed, urlOf } from './pictures.ts';

const { orgId: _orgId, ...columns } = getTableColumns(itineraryDayMedia);

const onceOnDay = onceIn('tms_itinerary_day_media_org_day_file_key');

export const DayPicture = createSelectSchema(itineraryDayMedia)
  .omit({ orgId: true })
  .extend({ url: z.string() });

type Row = Omit<typeof itineraryDayMedia.$inferSelect, 'orgId'>;

const shown = (row: Row) => ({ ...row, url: urlOf(row.fileId) });

/** The pictures of every day of one itinerary version, by day and in each day's order. */
export const dayPicturesOf = async (tx: Tx, itineraryId: string) =>
  (
    await tx
      .select(columns)
      .from(itineraryDayMedia)
      .where(eq(itineraryDayMedia.itineraryId, itineraryId))
      .orderBy(
        asc(itineraryDayMedia.dayNumber),
        asc(itineraryDayMedia.position),
        asc(itineraryDayMedia.id),
      )
  ).map(shown);

/** A version takes picture changes only while it is a draft; the database refuses them after. */
const assertDraft = async (tx: Tx, itineraryId: string) => {
  const version = found(
    (
      await tx
        .select({ status: itineraries.status })
        .from(itineraries)
        .where(eq(itineraries.id, itineraryId))
        .for('update')
    )[0],
    'No such itinerary',
  );

  if (version.status !== 'draft') {
    throw conflict(
      'A published itinerary never changes: start a new version to change its pictures',
    );
  }
};

const loadPicture = async (tx: Tx, id: string) => {
  const picture = found(
    (await tx.select(columns).from(itineraryDayMedia).where(eq(itineraryDayMedia.id, id)))[0],
    'No such picture',
  );

  await assertDraft(tx, picture.itineraryId);

  return picture;
};

/** Copies one version's day pictures to a new draft: its days start the same. */
export const copyDayPictures = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  fromId: string,
  toId: string,
) => {
  const pictures = await tx
    .select(columns)
    .from(itineraryDayMedia)
    .where(eq(itineraryDayMedia.itineraryId, fromId));

  if (pictures.length) {
    await tx.insert(itineraryDayMedia).values(
      pictures.map(({ id: _id, createdAt: _at, updatedAt: _changed, ...row }) => ({
        ...row,
        orgId: member.orgId,
        itineraryId: toId,
        createdBy: member.userId,
      })),
    );
  }
};

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "The pictures of an itinerary version's days, in order, with their words in each language",
  })
  .input(z.object({ itineraryId: Id }))
  .output(z.array(DayPicture))
  .handler(async ({ input, context: { tx, member } }) => {
    await assertFitItinerary(tx, member, input.itineraryId);

    return dayPicturesOf(tx, input.itineraryId);
  });

/** Adds a picture from core's file storage to a day of a draft version, after its others. */
const add = callsCore(PERMISSIONS.tourManage)
  .route({
    summary: 'Add a picture uploaded to core to a day of a draft itinerary, after its others',
  })
  .input(
    PictureWords.partial().extend({
      itineraryId: Id,
      dayNumber: z.int().min(1).max(365),
      fileId: Id,
    }),
  )
  .output(DayPicture)
  .handler(async ({ input: { itineraryId, dayNumber, fileId, ...words }, context: { member } }) => {
    await withOrg(member.orgId, (tx) => assertDraft(tx, itineraryId));

    const file = await pictureOf(member.orgId, fileId);

    return withOrg(member.orgId, async (tx) => {
      await assertDraft(tx, itineraryId);

      const [last] = await tx
        .select({ position: max(itineraryDayMedia.position) })
        .from(itineraryDayMedia)
        .where(
          and(
            eq(itineraryDayMedia.itineraryId, itineraryId),
            eq(itineraryDayMedia.dayNumber, dayNumber),
          ),
        );

      const [saved] = await tx
        .insert(itineraryDayMedia)
        .values({
          ...words,
          orgId: member.orgId,
          itineraryId,
          dayNumber,
          fileId,
          position: (last?.position ?? -1) + 1,
          name: file.name,
          contentType: file.contentType,
          createdBy: member.userId,
        })
        .returning(columns)
        .catch(onceOnDay);

      return shown(found(saved, 'The picture was not saved'));
    });
  });

const update = writes(PERMISSIONS.tourManage)
  .route({
    summary: "Change a day picture's alt text and caption in each language, or mark it decorative",
  })
  .input(PictureWords.partial().extend({ id: Id }))
  .output(DayPicture)
  .handler(async ({ input: { id, ...words }, context: { tx } }) => {
    await loadPicture(tx, id);

    const [saved] = await tx
      .update(itineraryDayMedia)
      .set({ ...words, updatedAt: new Date() })
      .where(eq(itineraryDayMedia.id, id))
      .returning(columns);

    return shown(found(saved, 'No such picture'));
  });

/** Puts one day's pictures in the order given: every one of them, each once. */
const reorder = writes(PERMISSIONS.tourManage)
  .route({
    summary: "Put one day's pictures in the order given, every one of them once",
  })
  .input(z.object({ itineraryId: Id, dayNumber: z.int().min(1), ids: z.array(Id).max(100) }))
  .output(z.array(DayPicture))
  .handler(async ({ input, context: { tx } }) => {
    await assertDraft(tx, input.itineraryId);

    const day = (await dayPicturesOf(tx, input.itineraryId)).filter(
      (picture) => picture.dayNumber === input.dayNumber,
    );

    const ids = new Set(input.ids);

    if (
      ids.size !== input.ids.length ||
      day.length !== ids.size ||
      day.some((picture) => !ids.has(picture.id))
    ) {
      throw conflict("Give every one of the day's pictures once, in its new order");
    }

    await inOrder(input.ids, (id, position) =>
      tx
        .update(itineraryDayMedia)
        .set({ position, updatedAt: new Date() })
        .where(eq(itineraryDayMedia.id, id)),
    );

    return dayPicturesOf(tx, input.itineraryId);
  });

/** Takes the picture off the day; core keeps the file while anything else shows it. */
const remove = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      'Take a picture off a draft itinerary day; says whether anything else still shows its file',
  })
  .input(z.object({ id: Id }))
  .output(Released)
  .handler(async ({ input, context: { tx } }) => {
    const picture = await loadPicture(tx, input.id);

    await tx.delete(itineraryDayMedia).where(eq(itineraryDayMedia.id, picture.id));

    return {
      id: picture.id,
      fileId: picture.fileId,
      stillUsed: await stillUsed(tx, picture.fileId, {}),
    };
  });

export const dayMediaProcedures = { list, add, update, reorder, remove };
