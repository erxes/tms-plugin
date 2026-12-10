import { and, arrayContains, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { CONTENT_LANGUAGES, itineraries, itineraryDays, tours } from '#/db/schema/catalog.ts';
import { itineraryDayMedia, tourRevisions } from '#/db/schema/content.ts';
import { PublicDay } from '#/modules/tours/daySchema.ts';
import { programmeOf } from '#/modules/tours/programme.ts';

type Language = (typeof CONTENT_LANGUAGES)[number];

export const BookedProgramme = z.object({
  itinerary: z.array(PublicDay),
  dayPictures: z.array(
    z.object({
      fileId: z.string(),
      dayNumber: z.int(),
      alt: z.string(),
      caption: z.string(),
    }),
  ),
  itineraryFallback: z.boolean(),
  itineraryLanguage: z.enum(CONTENT_LANGUAGES).nullable(),
});

/** A booking without a recorded version cannot be attributed to a later public revision. */
const purchased = async (tx: Tx, bookingId: string) =>
  (
    await tx
      .select({
        id: itineraries.id,
        publication: itineraries.publication,
        tourId: tours.id,
        contentLanguage: tours.contentLanguage,
      })
      .from(bookings)
      .innerJoin(
        itineraries,
        and(eq(itineraries.id, bookings.itineraryId), eq(itineraries.tourId, bookings.tourId)),
      )
      .innerJoin(tours, eq(tours.id, itineraries.tourId))
      .where(and(eq(bookings.id, bookingId), eq(itineraries.status, 'published')))
  )[0];

export const bookedProgramme = async (tx: Tx, bookingId: string, language?: Language) => {
  const version = await purchased(tx, bookingId);

  if (!version)
    return { itinerary: [], dayPictures: [], itineraryFallback: false, itineraryLanguage: null };

  const [first] = version.publication
    ? []
    : await tx
        .select({ content: tourRevisions.content })
        .from(tourRevisions)
        .where(
          and(eq(tourRevisions.tourId, version.tourId), eq(tourRevisions.itineraryId, version.id)),
        )
        .orderBy(asc(tourRevisions.version))
        .limit(1);

  const read = await programmeOf(
    tx,
    version,
    first?.content.contentLanguage ?? version.contentLanguage,
    language,
  );

  const legacy = read.days.flatMap((day) =>
    day.imageIds.map((fileId) => ({
      fileId,
      dayNumber: day.dayNumber,
      alt: '',
      caption: '',
    })),
  );

  const dayKeys = new Set(read.pictures.map(({ dayNumber, fileId }) => `${dayNumber}:${fileId}`));

  return {
    itinerary: read.days,
    dayPictures: [
      ...legacy.filter(({ dayNumber, fileId }) => !dayKeys.has(`${dayNumber}:${fileId}`)),
      ...read.pictures,
    ],
    itineraryFallback: read.fellBack,
    itineraryLanguage: read.fallbackLanguage,
  };
};

/** Membership of a file in the exact purchased version, after the caller proves booking access. */
export const bookedPhoto = async (tx: Tx, bookingId: string, fileId: string) => {
  const version = await purchased(tx, bookingId);

  if (!version) return false;

  const [modern] = await tx
    .select({ id: itineraryDayMedia.id })
    .from(itineraryDayMedia)
    .where(and(eq(itineraryDayMedia.itineraryId, version.id), eq(itineraryDayMedia.fileId, fileId)))
    .limit(1);

  if (modern) return true;

  const [older] = await tx
    .select({ id: itineraryDays.id })
    .from(itineraryDays)
    .where(
      and(
        eq(itineraryDays.itineraryId, version.id),
        arrayContains(itineraryDays.imageIds, [fileId]),
      ),
    )
    .limit(1);

  return Boolean(older);
};
