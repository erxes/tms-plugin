import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { itineraryDayMedia } from '#/db/schema/content.ts';
import { inOrder } from '#/lib/sequence.ts';
import { conflict, Id } from '../shared.ts';
import { dayPicturesOf } from './dayMedia.ts';
import { loadDraft } from './itineraryRows.ts';
import { pictureOf, PictureWords } from './pictures.ts';
import { ContentToken } from './review.ts';

const PictureInput = PictureWords.extend({
  id: Id.optional(),
  dayNumber: z.int().min(1).max(365),
  fileId: Id,
});

export const GalleryInput = z.object({
  reviewToken: ContentToken,
  pictures: z.array(PictureInput).max(4000),
});

type PictureInput = z.infer<typeof PictureInput>;

type GalleryInput = z.infer<typeof GalleryInput>;

type FileDetails = { name: string; contentType: string };

/** Existing attachments are already verified. Check each new file in Core before the write. */
export const galleryFiles = async (orgId: string, id: string, gallery: GalleryInput) => {
  const existing = await withOrg(orgId, async (tx) => {
    await loadDraft(tx, id);

    return dayPicturesOf(tx, id);
  });

  const files = new Map<string, FileDetails>(existing.map((picture) => [picture.fileId, picture]));

  const added = [...new Set(gallery.pictures.map((picture) => picture.fileId))].filter(
    (fileId) => !files.has(fileId),
  );

  await inOrder(added, async (fileId) => {
    files.set(fileId, await pictureOf(orgId, fileId));
  });

  return files;
};

/** Swap day numbers without colliding when the same file is used on two days. */
export const writeGallery = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  itineraryId: string,
  pictures: PictureInput[],
  files: Map<string, FileDetails>,
  days: { dayNumber: number }[],
) => {
  const known = new Map((await dayPicturesOf(tx, itineraryId)).map((row) => [row.id, row]));
  // A day may still be unwritten, saved later: a picture only has to sit on a written one.
  const positions = new Map(days.map(({ dayNumber }) => [dayNumber, 0]));

  const usedIds = new Set<string>();
  const attached = new Set<string>();

  const rows = pictures.map(({ id, dayNumber, fileId, ...words }) => {
    const position = positions.get(dayNumber);
    const file = files.get(fileId);
    const previous = id ? known.get(id) : undefined;
    const key = `${dayNumber}:${fileId}`;

    if (position === undefined || attached.has(key) || (id && (!previous || usedIds.has(id))))
      throw conflict('Each photo must belong to a saved day and appear there only once');

    if (!file) throw conflict('The gallery changed. Reload saved days before saving photos.');

    attached.add(key);

    if (id) usedIds.add(id);
    positions.set(dayNumber, position + 1);

    return {
      ...words,
      id,
      itineraryId,
      dayNumber,
      fileId,
      position,
      name: file.name,
      contentType: file.contentType,
      orgId: member.orgId,
      createdBy: previous?.createdBy ?? member.userId,
      createdAt: previous?.createdAt,
    };
  });

  await tx.delete(itineraryDayMedia).where(eq(itineraryDayMedia.itineraryId, itineraryId));

  if (rows.length) await tx.insert(itineraryDayMedia).values(rows);
};

export const TemplatePhoto = PictureInput.omit({ id: true }).extend({
  name: z.string(),
  contentType: z.string(),
});
