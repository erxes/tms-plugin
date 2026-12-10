import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { itineraries, itineraryDays } from '#/db/schema/catalog.ts';
import { translations } from '#/db/schema/translations.ts';
import { reads, writes } from '#/orpc.ts';
import { Id, Language, refuse, Short, Tags, Text } from '../shared.ts';
import { announce } from '../tours/events.ts';
import { assertFitContent } from '../tours/private-content.ts';
import { loadTour } from '../tours/tours.ts';
import { languagesOf, Translation, translationColumns } from './rows.ts';

const TourItem = z.object({
  objectType: z.literal('tour'),
  objectId: Id,
  name: Short.default(''),
  description: Text.default(''),
  category: Short.default(''),
  destination: Short.default(''),
  tourType: Short.default(''),
  difficulty: Short.default(''),
  included: Tags.default([]),
  excluded: Tags.default([]),
});

const DayItem = z.object({
  objectType: z.literal('itinerary_day'),
  objectId: Id,
  title: Short.default(''),
  description: Text.default(''),
  location: Short.default(''),
  activities: Tags.default([]),
  accommodation: Short.default(''),
  transport: Short.default(''),
});

const Item = z.discriminatedUnion('objectType', [TourItem, DayItem]);

/** Only the languages Settings names; the default language is the tour itself. */
const checkLanguage = async (tx: Tx, language: string) => {
  if (!(await languagesOf(tx)).includes(language)) {
    throw refuse(
      'BAD_REQUEST',
      'Add {{language}} to the translation languages in Settings first',
      { language },
      { data: { language } },
    );
  }
};

/** The version the portal shows (the latest published), else the latest draft. */
const currentItinerary = async (tx: Tx, tourId: string) => {
  const [itinerary] = await tx
    .select({ id: itineraries.id })
    .from(itineraries)
    .where(eq(itineraries.tourId, tourId))
    .orderBy(sql`${itineraries.status} = 'published' desc`, desc(itineraries.version))
    .limit(1);

  return itinerary?.id ?? null;
};

const dayIdsOf = async (tx: Tx, tourId: string, itineraryId?: string) =>
  (
    await tx
      .select({ id: itineraryDays.id })
      .from(itineraryDays)
      .innerJoin(itineraries, eq(itineraries.id, itineraryDays.itineraryId))
      .where(
        and(
          eq(itineraries.tourId, tourId),
          itineraryId ? eq(itineraries.id, itineraryId) : undefined,
        ),
      )
  ).map((day) => day.id);

/** The tour's own row and its days' rows. */
const ofTour = (tourId: string, dayIds: string[]) =>
  or(
    and(eq(translations.objectType, 'tour'), eq(translations.objectId, tourId)),
    dayIds.length
      ? and(eq(translations.objectType, 'itinerary_day'), inArray(translations.objectId, dayIds))
      : undefined,
  );

const rowsOf = (tx: Tx, language: string, tourId: string, dayIds: string[]) =>
  tx
    .select(translationColumns)
    .from(translations)
    .where(and(eq(translations.language, language), ofTour(tourId, dayIds)))
    .orderBy(translations.objectType, translations.objectId);

const list = reads(PERMISSIONS.view)
  .route({
    summary:
      "List a tour's translations in one of the organisation's languages: the tour and the days of its itinerary (the latest published version unless one is given)",
  })
  .input(z.object({ tourId: Id, language: Language, itineraryId: Id.optional() }))
  .output(z.object({ itineraryId: z.string().nullable(), items: z.array(Translation) }))
  .handler(async ({ input, context: { tx, member } }) => {
    await loadTour(tx, input.tourId);
    await assertFitContent(tx, member, input.tourId);
    await checkLanguage(tx, input.language);

    const itineraryId = input.itineraryId ?? (await currentItinerary(tx, input.tourId));
    const dayIds = itineraryId ? await dayIdsOf(tx, input.tourId, itineraryId) : [];

    if (input.itineraryId && !dayIds.length) {
      const [own] = await tx
        .select({ id: itineraries.id })
        .from(itineraries)
        .where(and(eq(itineraries.id, input.itineraryId), eq(itineraries.tourId, input.tourId)));

      if (!own) throw refuse('NOT_FOUND', 'No such itinerary');
    }

    return { itineraryId, items: await rowsOf(tx, input.language, input.tourId, dayIds) };
  });

/** Nothing translated: the row goes, so every field shows its default. */
const empty = ({ objectType: _type, objectId: _id, ...fields }: z.infer<typeof Item>) =>
  Object.values(fields).every((value) => (Array.isArray(value) ? !value.length : !value));

const save = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      "Save a tour's translations in one language: each item replaces the tour's or an itinerary day's translated fields; an empty item removes it",
  })
  .input(
    z.object({
      tourId: Id,
      language: Language,
      items: z.array(Item).min(1).max(501),
    }),
  )
  .output(z.array(Translation))
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.tourId);

    await checkLanguage(tx, input.language);

    const days = new Set(await dayIdsOf(tx, tour.id));

    for (const item of input.items) {
      const own = item.objectType === 'tour' ? item.objectId === tour.id : days.has(item.objectId);

      if (!own) {
        throw refuse(
          'BAD_REQUEST',
          'Only this tour and its itinerary days are translated here',
          {},
          { data: { objectType: item.objectType, objectId: item.objectId } },
        );
      }
    }

    // Each item replaces the object's row; one sent twice counts once, the last winning.
    const items = [...new Map(input.items.map((item) => [item.objectId, item])).values()];
    const kept = items.filter((item) => !empty(item));

    await tx.delete(translations).where(
      and(
        eq(translations.language, input.language),
        inArray(
          translations.objectId,
          items.map((item) => item.objectId),
        ),
      ),
    );

    const saved = kept.length
      ? await tx
          .insert(translations)
          .values(kept.map((item) => ({ ...item, orgId: member.orgId, language: input.language })))
          .returning(translationColumns)
      : [];

    await announce(tx, member, 'tms.tour.updated', tour, [`${input.language} translation`]);

    return saved;
  });

const remove = writes(PERMISSIONS.tourManage)
  .route({
    summary: "Remove a tour's translation in one language, its itinerary days' included",
  })
  .input(z.object({ tourId: Id, language: Language }))
  .output(z.object({ tourId: z.string(), language: z.string(), removed: z.int() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.tourId);
    const dayIds = await dayIdsOf(tx, tour.id);

    const removed = await tx
      .delete(translations)
      .where(and(eq(translations.language, input.language), ofTour(tour.id, dayIds)))
      .returning({ id: translations.id });

    if (removed.length) {
      await announce(tx, member, 'tms.tour.updated', tour, [`${input.language} translation`]);
    }

    return { tourId: tour.id, language: input.language, removed: removed.length };
  });

export const translationProcedures = { list, save, remove };
