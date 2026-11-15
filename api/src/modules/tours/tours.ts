import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, getTableColumns, ilike, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import {
  itineraries,
  itineraryDays,
  priceRules,
  TOUR_CODE_INDEX,
  TOUR_STATUSES,
  tours,
} from '#/db/schema/catalog.ts';
import { reads, writes } from '#/orpc.ts';
import {
  CancellationPolicy,
  conflict,
  Currency,
  escapeLike,
  found,
  Id,
  Name,
  Page,
  pageOf,
  Short,
  Tags,
  Text,
} from '../shared.ts';

const { orgId, ...columns } = getTableColumns(tours);

const {
  id: _dayId,
  orgId: _dayOrg,
  itineraryId: _dayItinerary,
  createdAt: _dayCreated,
  updatedAt: _dayUpdated,
  ...dayFields
} = getTableColumns(itineraryDays);

export const Tour = createSelectSchema(tours, { cancellationPolicy: CancellationPolicy }).omit({
  orgId: true,
});

const Fields = z.object({
  code: z.string().trim().min(1).max(40),
  name: Name,
  category: Short.optional(),
  destination: Short.optional(),
  tourType: Short.optional(),
  durationDays: z.int().min(1).max(365),
  description: Text.optional(),
  difficulty: Short.optional(),
  minGroupSize: z.int().min(1).max(10_000).optional(),
  maxGroupSize: z.int().min(1).max(10_000).nullable().optional(),
  included: Tags.optional(),
  excluded: Tags.optional(),
  currency: Currency,
  cancellationPolicy: CancellationPolicy.optional(),
});

/** Postgres's 23505 on the code index becomes TOUR_CODE_TAKEN. */
const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === TOUR_CODE_INDEX) {
    throw conflict('Another tour has this code', { code });
  }

  throw error;
};

export const loadTour = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(tours).where(eq(tours.id, id)))[0], 'No such tour');

const list = reads(PERMISSIONS.view)
  .input(Page.extend({ search: Short.optional(), status: z.enum(TOUR_STATUSES).optional() }))
  .output(z.object({ items: z.array(Tour), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx } }) => {
    const pattern = input.search ? `%${escapeLike(input.search)}%` : undefined;

    const rows = await tx
      .select(columns)
      .from(tours)
      .where(
        and(
          pattern ? or(ilike(tours.name, pattern), ilike(tours.code, pattern)) : undefined,
          input.status ? eq(tours.status, input.status) : undefined,
          input.cursor
            ? sql`(${tours.createdAt}, ${tours.id}) < (select created_at, id from ${tours} where id = ${input.cursor})`
            : undefined,
        ),
      )
      .orderBy(desc(tours.createdAt), desc(tours.id))
      .limit(input.limit + 1);

    return pageOf(rows, input.limit);
  });

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Tour)
  .handler(async ({ input, context: { tx } }) => loadTour(tx, input.id));

type TourRow = z.infer<typeof Tour>;

const checkGroup = ({ minGroupSize, maxGroupSize }: TourRow) => {
  if (maxGroupSize !== null && minGroupSize > maxGroupSize) {
    throw conflict(
      `The smallest group (${minGroupSize}) can't be larger than the largest (${maxGroupSize})`,
      { minGroupSize, maxGroupSize },
    );
  }
};

export const copyDays = async (tx: Tx, member: PluginMember, from: string, to: string) => {
  const days = await tx
    .select(dayFields)
    .from(itineraryDays)
    .where(eq(itineraryDays.itineraryId, from));

  if (days.length) {
    await tx
      .insert(itineraryDays)
      .values(days.map((day) => ({ ...day, orgId: member.orgId, itineraryId: to })));
  }
};

const copyLatestItinerary = async (tx: Tx, member: PluginMember, from: string, to: string) => {
  const [latest] = await tx
    .select({ id: itineraries.id, notes: itineraries.notes })
    .from(itineraries)
    .where(eq(itineraries.tourId, from))
    .orderBy(desc(itineraries.version))
    .limit(1);

  if (!latest) return;

  const [draft] = await tx
    .insert(itineraries)
    .values({ orgId: member.orgId, tourId: to, version: 1, notes: latest.notes })
    .returning({ id: itineraries.id });

  await copyDays(tx, member, latest.id, found(draft, 'The itinerary was not saved').id);
};

const announce = (
  tx: Tx,
  member: PluginMember,
  type: 'tms.tour.created' | 'tms.tour.updated',
  tour: TourRow,
  changed: string[] = [],
) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type,
    entityType: 'tour',
    entityId: tour.id,
    payload: { tourId: tour.id, code: tour.code, name: tour.name, status: tour.status, changed },
    actorUserId: member.userId,
  });

const create = writes(PERMISSIONS.tourManage)
  .input(Fields)
  .output(Tour)
  .handler(async ({ input, context: { tx, member } }) => {
    const [saved] = await tx
      .insert(tours)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(columns)
      .catch(codeTaken(input.code));

    const tour = found(saved, 'The tour was not saved');

    checkGroup(tour);
    await announce(tx, member, 'tms.tour.created', tour);

    return tour;
  });

const update = writes(PERMISSIONS.tourManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Tour)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const [saved] = await tx
      .update(tours)
      .set(fields)
      .where(eq(tours.id, id))
      .returning(columns)
      .catch(codeTaken(fields.code ?? ''));

    const tour = found(saved, 'No such tour');

    checkGroup(tour);
    await announce(tx, member, 'tms.tour.updated', tour, Object.keys(fields));

    return tour;
  });

/** A copy as a draft, with its latest itinerary and its tour-level prices. */
const duplicate = writes(PERMISSIONS.tourManage)
  .input(z.object({ id: Id, code: z.string().trim().min(1).max(40), name: Name }))
  .output(Tour)
  .handler(async ({ input, context: { tx, member } }) => {
    const { id, createdAt, updatedAt, ...source } = await loadTour(tx, input.id);

    const [copy] = await tx
      .insert(tours)
      .values({
        ...source,
        code: input.code,
        name: input.name,
        status: 'draft',
        orgId: member.orgId,
        createdBy: member.userId,
      })
      .returning(columns)
      .catch(codeTaken(input.code));

    const tour = found(copy, 'The tour was not saved');

    await announce(tx, member, 'tms.tour.created', tour);

    const rules = await tx
      .select()
      .from(priceRules)
      .where(and(eq(priceRules.tourId, id), sql`${priceRules.departureId} is null`));

    if (rules.length) {
      await tx.insert(priceRules).values(
        rules.map(({ id: _id, createdAt: _c, updatedAt: _u, ...rule }) => ({
          ...rule,
          tourId: tour.id,
        })),
      );
    }

    await copyLatestItinerary(tx, member, id, tour.id);

    return tour;
  });

/** Published needs a description, a published itinerary and an adult price. */
const missingToPublish = async (tx: Tx, tour: z.infer<typeof Tour>) => {
  const [itinerary] = await tx
    .select({ id: itineraries.id })
    .from(itineraries)
    .where(and(eq(itineraries.tourId, tour.id), eq(itineraries.status, 'published')))
    .limit(1);

  const [price] = await tx
    .select({ id: priceRules.id })
    .from(priceRules)
    .where(
      and(
        eq(priceRules.tourId, tour.id),
        eq(priceRules.passengerType, 'adult'),
        eq(priceRules.active, true),
      ),
    )
    .limit(1);

  return [
    tour.description ? null : 'a description',
    itinerary ? null : 'a published itinerary',
    price ? null : 'an adult price',
  ].filter((item) => item !== null);
};

const setStatus = writes(PERMISSIONS.tourPublish)
  .input(z.object({ id: Id, status: z.enum(TOUR_STATUSES) }))
  .output(Tour)
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.id);

    if (input.status === 'published') {
      const missing = await missingToPublish(tx, tour);

      if (missing.length)
        throw conflict(`To publish, the tour needs ${missing.join(', ')}`, { missing });
    }

    const [saved] = await tx
      .update(tours)
      .set({ status: input.status })
      .where(eq(tours.id, tour.id))
      .returning(columns);

    if (input.status === 'published' && tour.status !== 'published') {
      await publishEvent(tx, {
        orgId: member.orgId,
        type: 'tms.tour.published',
        entityType: 'tour',
        entityId: tour.id,
        payload: { tourId: tour.id, code: tour.code, name: tour.name },
        summary: `Published ${tour.name}`,
        actorUserId: member.userId,
      });
    }

    return found(saved, 'No such tour');
  });

export const tourProcedures = { list, get, create, update, duplicate, setStatus };
