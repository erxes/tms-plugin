import { asc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { itineraries, itineraryDays, type ItineraryPublication } from '#/db/schema/catalog.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { DayPicture, dayPicturesOf } from './dayMedia.ts';
import { readDayTranslations } from './dayPublication.ts';
import { EditedDay } from './daySchema.ts';
import { contentToken, ContentToken } from './review.ts';

const {
  orgId: _dayOrg,
  itineraryId: _itineraryId,
  createdAt,
  updatedAt,
  ...dayColumns
} = getTableColumns(itineraryDays);

export const Itinerary = createSelectSchema(itineraries).omit({ orgId: true, publication: true });

export const daysOf = (tx: Tx, id: string) =>
  tx
    .select(dayColumns)
    .from(itineraryDays)
    .where(eq(itineraryDays.itineraryId, id))
    .orderBy(asc(itineraryDays.dayNumber), asc(itineraryDays.position));

/** A member's view of the days: each with the name of its supplier. */
const editedDaysOf = (tx: Tx, id: string) =>
  tx
    .select({ ...dayColumns, supplierName: suppliers.name })
    .from(itineraryDays)
    .leftJoin(suppliers, eq(suppliers.id, itineraryDays.supplierId))
    .where(eq(itineraryDays.itineraryId, id))
    .orderBy(asc(itineraryDays.dayNumber), asc(itineraryDays.position));

type ItineraryRow = Omit<typeof itineraries.$inferSelect, 'orgId'>;

type DayRow = Awaited<ReturnType<typeof daysOf>>[number];

export const daysToken = ({ id, coverImageId, notes }: ItineraryRow, days: DayRow[]) =>
  contentToken({ id, coverImageId, notes, days });

export const reviewTokenOf = (
  token: string,
  pictures: Awaited<ReturnType<typeof dayPicturesOf>>,
  translations: ItineraryPublication['translations'],
) => contentToken([token, pictures, translations]);

export const reviewTranslationsOf = (tx: Tx, row: ItineraryRow) =>
  row.publication?.translations ?? readDayTranslations(tx, row.id);

export const ReviewedItinerary = Itinerary.extend({
  days: z.array(EditedDay),
  daysToken: ContentToken,
  reviewToken: ContentToken,
  pictureCount: z.int(),
  pictures: z.array(DayPicture),
});

export const reviewedItinerary = async (tx: Tx, row: ItineraryRow) => {
  const days = await editedDaysOf(tx, row.id);

  const token = daysToken(
    row,
    days.map(({ supplierName: _supplier, ...day }) => day),
  );

  const pictures = await dayPicturesOf(tx, row.id);

  return {
    ...row,
    days,
    daysToken: token,
    reviewToken: reviewTokenOf(token, pictures, await reviewTranslationsOf(tx, row)),
    pictureCount: pictures.length,
    pictures,
  };
};
