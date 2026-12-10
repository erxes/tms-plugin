import { and, asc, count, eq, getTableColumns, max, sql } from 'drizzle-orm';
import type { PluginMember } from '@erxes/plugin-sdk';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { assertFitContent } from './private-content.ts';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { MEDIA_ROLES, tourMedia } from '#/db/schema/content.ts';
import { inOrder } from '#/lib/sequence.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { conflict, found, Id } from '../shared.ts';
import {
  onceIn,
  pictureOf,
  PictureWords,
  productShows,
  Released,
  stillUsed,
  urlOf,
} from './pictures.ts';
import { keepPublished } from './revisions.ts';
import { announce } from './events.ts';
import { loadTour } from './tours.ts';

const { orgId: _orgId, ...columns } = getTableColumns(tourMedia);

export const mediaColumns = columns;

const onceOnTour = onceIn('tms_tour_media_org_tour_file_key');

export const Media = createSelectSchema(tourMedia)
  .omit({ orgId: true })
  .extend({ url: z.string() });

type Row = Omit<typeof tourMedia.$inferSelect, 'orgId'>;

export const shown = (row: Row) => ({ ...row, url: urlOf(row.fileId) });

/** The tour's pictures: its cover first, then the gallery in its order. */
export const mediaOf = async (tx: Tx, tourId: string) =>
  (
    await tx
      .select(columns)
      .from(tourMedia)
      .where(eq(tourMedia.tourId, tourId))
      .orderBy(sql`${tourMedia.role} = 'cover' desc`, asc(tourMedia.position), asc(tourMedia.id))
  ).map(shown);

const loadMedia = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(tourMedia).where(eq(tourMedia.id, id)))[0],
    'No such picture',
  );

/**
 * A picture change: a published tour keeps what the public reads (its revision) until the next
 * publish, and the change is said on the tour's timeline once made.
 */
export const changing = async (tx: Tx, member: PluginMember, tourId: string, what: string) => {
  await keepPublished(tx, member.orgId, tourId);

  return {
    done: async () => announce(tx, member, 'tms.tour.updated', await loadTour(tx, tourId), [what]),
  };
};

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "A tour's pictures, cover first, then the gallery in order, with their words in each language",
  })
  .input(z.object({ tourId: Id }))
  .output(z.array(Media))
  .handler(async ({ input, context: { tx, member } }) => {
    await assertFitContent(tx, member, input.tourId);

    return mediaOf(tx, input.tourId);
  });

/** Where the next picture goes, and whether the tour has a cover yet. */
export const placeFor = async (tx: Tx, tourId: string) => {
  // Pictures added at once take turns on the tour's row: each sees whether a cover exists.
  await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, tourId)).for('update');

  const [stats] = await tx
    .select({
      last: max(tourMedia.position),
      covers: count(sql`case when ${tourMedia.role} = 'cover' then 1 end`),
    })
    .from(tourMedia)
    .where(eq(tourMedia.tourId, tourId));

  return { position: (stats?.last ?? -1) + 1, covered: (stats?.covers ?? 0) > 0 };
};

/**
 * Adds a picture uploaded to core's file storage. The tour's first picture becomes its cover;
 * `cover` makes this one the cover and the old cover a gallery picture.
 */
const add = callsCore(PERMISSIONS.tourManage)
  .route({
    summary: 'Add a picture uploaded to core to a tour; the first becomes its cover',
  })
  .input(
    PictureWords.partial().extend({ tourId: Id, fileId: Id, role: z.enum(MEDIA_ROLES).optional() }),
  )
  .output(Media)
  .handler(async ({ input: { tourId, fileId, role, ...words }, context: { member } }) => {
    await withOrg(member.orgId, (tx) => loadTour(tx, tourId));

    const file = await pictureOf(member.orgId, fileId);

    return withOrg(member.orgId, async (tx) => {
      const change = await changing(tx, member, tourId, 'pictures');
      const { position, covered } = await placeFor(tx, tourId);
      const cover = role === 'cover' || (role === undefined && !covered);

      if (cover) {
        await tx
          .update(tourMedia)
          .set({ role: 'gallery', updatedAt: new Date() })
          .where(and(eq(tourMedia.tourId, tourId), eq(tourMedia.role, 'cover')));
      }

      const [saved] = await tx
        .insert(tourMedia)
        .values({
          ...words,
          orgId: member.orgId,
          tourId,
          fileId,
          role: cover ? 'cover' : 'gallery',
          position,
          name: file.name,
          contentType: file.contentType,
          createdBy: member.userId,
        })
        .returning(columns)
        .catch(onceOnTour);

      await change.done();

      return shown(found(saved, 'The picture was not saved'));
    });
  });

/** Its words in either language, and whether it is only decoration. */
const update = writes(PERMISSIONS.tourManage)
  .route({
    summary: "Change a tour picture's alt text and caption in each language, or mark it decorative",
  })
  .input(PictureWords.partial().extend({ id: Id }))
  .output(Media)
  .handler(async ({ input: { id, ...words }, context: { tx, member } }) => {
    const picture = await loadMedia(tx, id);
    const change = await changing(tx, member, picture.tourId, 'picture words');

    const [saved] = await tx
      .update(tourMedia)
      .set({ ...words, updatedAt: new Date() })
      .where(eq(tourMedia.id, id))
      .returning(columns);

    await change.done();

    return shown(found(saved, 'No such picture'));
  });

/** Makes the picture the tour's cover; the old cover goes back to the gallery. */
const setCover = writes(PERMISSIONS.tourManage)
  .route({
    summary: "Make a picture the tour's cover; the old cover goes back to the gallery",
  })
  .input(z.object({ id: Id }))
  .output(z.array(Media))
  .handler(async ({ input, context: { tx, member } }) => {
    const picture = await loadMedia(tx, input.id);
    const change = await changing(tx, member, picture.tourId, 'cover');

    await tx
      .update(tourMedia)
      .set({ role: 'gallery', updatedAt: new Date() })
      .where(and(eq(tourMedia.tourId, picture.tourId), eq(tourMedia.role, 'cover')));
    await tx
      .update(tourMedia)
      .set({ role: 'cover', updatedAt: new Date() })
      .where(eq(tourMedia.id, picture.id));
    await change.done();

    return mediaOf(tx, picture.tourId);
  });

/** Puts the tour's pictures in the order given: every one of them, each once. */
const reorder = writes(PERMISSIONS.tourManage)
  .route({
    summary: "Put a tour's pictures in the order given, every one of them once",
  })
  .input(z.object({ tourId: Id, ids: z.array(Id).max(200) }))
  .output(z.array(Media))
  .handler(async ({ input, context: { tx, member } }) => {
    const current = await mediaOf(tx, input.tourId);
    const ids = new Set(input.ids);

    if (
      ids.size !== input.ids.length ||
      current.length !== ids.size ||
      current.some((row) => !ids.has(row.id))
    ) {
      throw conflict('Give every picture of the tour once, in its new order');
    }

    const change = await changing(tx, member, input.tourId, 'picture order');

    await inOrder(input.ids, (id, position) =>
      tx.update(tourMedia).set({ position, updatedAt: new Date() }).where(eq(tourMedia.id, id)),
    );
    await change.done();

    return mediaOf(tx, input.tourId);
  });

/**
 * Takes the picture off the tour. Core keeps the file: the member's UI deletes it there only when
 * nothing else shows it (another tour, an itinerary day, a published revision or the tour's core
 * product, whose photos stay its own).
 */
const remove = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      'Take a picture off a tour; says whether a tour, day, revision or product still shows its file',
  })
  .input(z.object({ id: Id }))
  .output(Released)
  .handler(async ({ input, context: { member } }) => {
    const { released, productId } = await withOrg(member.orgId, async (tx) => {
      const picture = await loadMedia(tx, input.id);
      const change = await changing(tx, member, picture.tourId, 'pictures');

      await tx.delete(tourMedia).where(eq(tourMedia.id, picture.id));
      await change.done();

      return {
        released: {
          id: picture.id,
          fileId: picture.fileId,
          stillUsed: await stillUsed(tx, picture.fileId, {}),
        },
        productId: (await loadTour(tx, picture.tourId)).productId,
      };
    });

    return {
      ...released,
      stillUsed:
        released.stillUsed || (await productShows(member.orgId, productId, released.fileId)),
    };
  });

/** Puts another file in the picture's place: its role, order and words stay. */
const replace = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      "Put another uploaded file in a tour picture's place, keeping its role, order and words",
  })
  .input(z.object({ id: Id, fileId: Id }))
  .output(z.object({ picture: Media, released: Released }))
  .handler(async ({ input, context: { member } }) => {
    await withOrg(member.orgId, (tx) => loadMedia(tx, input.id));

    const file = await pictureOf(member.orgId, input.fileId);

    const done = await withOrg(member.orgId, async (tx) => {
      const before = await loadMedia(tx, input.id);
      const change = await changing(tx, member, before.tourId, 'pictures');

      const [saved] = await tx
        .update(tourMedia)
        .set({
          fileId: file.id,
          name: file.name,
          contentType: file.contentType,
          updatedAt: new Date(),
        })
        .where(eq(tourMedia.id, before.id))
        .returning(columns)
        .catch(onceOnTour);

      await change.done();

      return {
        picture: shown(found(saved, 'No such picture')),
        released: {
          id: before.id,
          fileId: before.fileId,
          stillUsed: await stillUsed(tx, before.fileId, {}),
        },
        productId: (await loadTour(tx, before.tourId)).productId,
      };
    });

    const { released, productId, picture } = done;

    return {
      picture,
      released: {
        ...released,
        stillUsed:
          released.stillUsed || (await productShows(member.orgId, productId, released.fileId)),
      },
    };
  });

export const mediaProcedures = { list, add, update, setCover, reorder, remove, replace };
