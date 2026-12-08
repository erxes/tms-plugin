import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, count, desc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { itineraries, itineraryDays } from '#/db/schema/catalog.ts';
import { suppliers } from '#/db/schema/operations.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { conflict, found, Id, Name, say, Short, Tags, Text, TimeOfDay } from '../shared.ts';
import { copyTranslations, dropTranslations } from '../translations/rows.ts';
import { checkImages } from './images.ts';
import { loadTour } from './tours.ts';

const { orgId, ...columns } = getTableColumns(itineraries);

const {
  orgId: _dayOrg,
  itineraryId: _itineraryId,
  createdAt,
  updatedAt,
  ...dayColumns
} = getTableColumns(itineraryDays);

const Itinerary = createSelectSchema(itineraries).omit({ orgId: true });

export const ItineraryDay = createSelectSchema(itineraryDays).omit({
  orgId: true,
  itineraryId: true,
  createdAt: true,
  updatedAt: true,
});

const DayInput = z
  .object({
    /** A day the draft has keeps its id and its translations; without one it is a new day. */
    id: Id.optional(),
    dayNumber: z.int().min(1).max(365),
    imageIds: z.array(Id).max(5).default([]),
    title: Name,
    description: Text.default(''),
    location: Short.default(''),
    startTime: TimeOfDay.nullable().default(null),
    endTime: TimeOfDay.nullable().default(null),
    activities: Tags.default([]),
    meals: Tags.default([]),
    accommodation: Short.default(''),
    transport: Short.default(''),
    supplierId: Id.nullable().default(null),
    notes: Text.default(''),
  })
  .refine((day) => !day.startTime || !day.endTime || day.startTime < day.endTime, {
    message: 'A day entry ends after it starts',
    path: ['endTime'],
  });

const loadItinerary = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(itineraries).where(eq(itineraries.id, id)))[0],
    'No such itinerary',
  );

/** The draft, locked: saving, publishing and removing it each check it is still a draft. */
const loadDraft = async (tx: Tx, id: string) => {
  const itinerary = found(
    (await tx.select(columns).from(itineraries).where(eq(itineraries.id, id)).for('update'))[0],
    'No such itinerary',
  );

  if (itinerary.status !== 'draft') {
    throw conflict('A published itinerary never changes: start a new version');
  }

  return itinerary;
};

/** The latest published itinerary of the tour, or the given one if it is the tour's and published. */
export const publishedItinerary = async (tx: Tx, tourId: string, itineraryId?: string | null) => {
  const [itinerary] = await tx
    .select({ id: itineraries.id, coverImageId: itineraries.coverImageId })
    .from(itineraries)
    .where(
      and(
        eq(itineraries.tourId, tourId),
        eq(itineraries.status, 'published'),
        itineraryId ? eq(itineraries.id, itineraryId) : undefined,
      ),
    )
    .orderBy(desc(itineraries.version))
    .limit(1);

  if (itineraryId && !itinerary) throw conflict('Pick a published itinerary of this tour');

  return itinerary;
};

export const daysOf = (tx: Tx, id: string) =>
  tx
    .select(dayColumns)
    .from(itineraryDays)
    .where(eq(itineraryDays.itineraryId, id))
    .orderBy(asc(itineraryDays.dayNumber), asc(itineraryDays.position));

/** Copies the days of one version into another, each with its translations. */
export const copyDays = async (tx: Tx, member: PluginMember, from: string, to: string) => {
  const copies = (await daysOf(tx, from)).map((day) => ({
    ...day,
    from: day.id,
    id: randomUUID(),
  }));

  if (copies.length) {
    await tx
      .insert(itineraryDays)
      .values(
        copies.map(({ from: _from, ...day }) => ({ ...day, orgId: member.orgId, itineraryId: to })),
      );
  }

  await copyTranslations(
    tx,
    'itinerary_day',
    copies.map((copy) => ({ from: copy.from, to: copy.id })),
  );
};

/** A member's view of the days: each with the name of its supplier. */
const EditedDay = ItineraryDay.extend({ supplierName: z.string().nullable() });

const editedDaysOf = (tx: Tx, id: string) =>
  tx
    .select({ ...dayColumns, supplierName: suppliers.name })
    .from(itineraryDays)
    .leftJoin(suppliers, eq(suppliers.id, itineraryDays.supplierId))
    .where(eq(itineraryDays.itineraryId, id))
    .orderBy(asc(itineraryDays.dayNumber), asc(itineraryDays.position));

const list = reads(PERMISSIONS.view)
  .route({ summary: "List a tour's itinerary versions, newest first, each with its day count" })
  .input(z.object({ tourId: Id }))
  .output(z.array(Itinerary.extend({ dayCount: z.int() })))
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select({ ...columns, dayCount: count(itineraryDays.id) })
      .from(itineraries)
      .leftJoin(itineraryDays, eq(itineraryDays.itineraryId, itineraries.id))
      .where(eq(itineraries.tourId, input.tourId))
      .groupBy(itineraries.id)
      .orderBy(desc(itineraries.version)),
  );

const get = reads(PERMISSIONS.view)
  .route({ summary: 'Get one itinerary with its days in order, each with its supplier name' })
  .input(z.object({ id: Id }))
  .output(Itinerary.extend({ days: z.array(EditedDay) }))
  .handler(async ({ input, context: { tx } }) => ({
    ...(await loadItinerary(tx, input.id)),
    days: await editedDaysOf(tx, input.id),
  }));

/** The next version as a draft, starting from the latest version's days. */
const createDraft = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      "Start a tour's next itinerary version as a draft, copying the latest version's days; one draft at a time",
  })
  .input(z.object({ tourId: Id, notes: Text.default('') }))
  .output(Itinerary)
  .handler(async ({ input, context: { tx, member } }) => {
    await loadTour(tx, input.tourId);

    const [open] = await tx
      .select({ id: itineraries.id })
      .from(itineraries)
      .where(and(eq(itineraries.tourId, input.tourId), eq(itineraries.status, 'draft')));

    if (open)
      throw conflict('This tour already has a draft itinerary', {}, { itineraryId: open.id });

    const [latest] = await tx
      .select({
        id: itineraries.id,
        version: itineraries.version,
        coverImageId: itineraries.coverImageId,
      })
      .from(itineraries)
      .where(eq(itineraries.tourId, input.tourId))
      .orderBy(desc(itineraries.version))
      .limit(1);

    const [draft] = await tx
      .insert(itineraries)
      .values({
        orgId: member.orgId,
        tourId: input.tourId,
        version: (latest?.version ?? 0) + 1,
        notes: input.notes,
        coverImageId: latest?.coverImageId,
      })
      .returning(columns);

    const saved = found(draft, 'The itinerary was not saved');

    if (latest) await copyDays(tx, member, latest.id, saved.id);

    return saved;
  });

/** Replaces a draft's days with these, in this order. */
const saveDays = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      "Replace a draft itinerary's days, in the given order, with their images and times, and update the cover image and notes; a day sent with its id keeps its translations",
  })
  .input(
    z.object({
      id: Id,
      notes: Text.optional(),
      coverImageId: Id.nullable().optional(),
      days: z.array(DayInput).max(500),
    }),
  )
  .output(Itinerary.extend({ days: z.array(EditedDay) }))
  .handler(async ({ input, context: { member } }) => {
    const imageIds = input.days.flatMap((day) => day.imageIds);

    if (input.coverImageId) imageIds.push(input.coverImageId);
    await checkImages(member.orgId, imageIds);

    return withOrg(member.orgId, async (tx) => {
      const draft = await loadDraft(tx, input.id);
      const had = new Set((await daysOf(tx, draft.id)).map((day) => day.id));
      const kept = new Set<string>();

      const days = input.days.map(({ id, ...day }, position) => {
        const keep = id !== undefined && had.has(id) && !kept.has(id);

        if (keep) kept.add(id);

        return {
          ...day,
          id: keep ? id : randomUUID(),
          position,
          orgId: member.orgId,
          itineraryId: draft.id,
        };
      });

      await tx.delete(itineraryDays).where(eq(itineraryDays.itineraryId, draft.id));

      if (days.length) await tx.insert(itineraryDays).values(days);

      await dropTranslations(
        tx,
        'itinerary_day',
        [...had].filter((id) => !kept.has(id)),
      );

      await tx
        .update(itineraries)
        .set({ notes: input.notes, coverImageId: input.coverImageId, updatedAt: new Date() })
        .where(eq(itineraries.id, draft.id));

      return { ...(await loadItinerary(tx, draft.id)), days: await editedDaysOf(tx, draft.id) };
    });
  });

/** Every day of the tour has a plan, and no plan falls after the last day. */
const checkDays = (days: { dayNumber: number }[], durationDays: number) => {
  const numbers = new Set(days.map((day) => day.dayNumber));

  const missing = Array.from({ length: durationDays }, (_, index) => index + 1).filter(
    (day) => !numbers.has(day),
  );

  const beyond = [...numbers].filter((day) => day > durationDays);

  if (missing.length || beyond.length) {
    throw conflict(
      'The itinerary must cover days 1 to {{days}}: {{problems}}',
      {
        days: durationDays,
        problems: [
          ...(missing.length ? [say('days missing: {{days}}', { days: missing.join(', ') })] : []),
          ...(beyond.length
            ? [say('days past the end: {{days}}', { days: beyond.join(', ') })]
            : []),
        ],
      },
      { missing, beyond },
    );
  }
};

const publish = writes(PERMISSIONS.tourPublish)
  .route({
    summary:
      'Publish a draft itinerary once it covers every day of the tour and none past its last day',
  })
  .input(z.object({ id: Id }))
  .output(Itinerary)
  .handler(async ({ input, context: { tx } }) => {
    const draft = await loadDraft(tx, input.id);
    const tour = await loadTour(tx, draft.tourId);

    checkDays(await daysOf(tx, draft.id), tour.durationDays);

    const [published] = await tx
      .update(itineraries)
      .set({ status: 'published', publishedAt: new Date() })
      .where(eq(itineraries.id, draft.id))
      .returning(columns);

    return found(published, 'No such itinerary');
  });

const removeDraft = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      'Delete a draft itinerary, its days and their translations; a published one never changes',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const draft = await loadDraft(tx, input.id);

    await dropTranslations(
      tx,
      'itinerary_day',
      (await daysOf(tx, draft.id)).map((day) => day.id),
    );
    await tx.delete(itineraries).where(eq(itineraries.id, draft.id));

    return { id: draft.id };
  });

export const itineraryProcedures = { list, get, createDraft, saveDays, publish, removeDraft };
