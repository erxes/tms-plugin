import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { itineraries, priceRules, TOUR_STATUSES, tours } from '#/db/schema/catalog.ts';
import { callsCore } from '#/orpc.ts';
import { conflict, found, Id, Name, say } from '../shared.ts';
import { copyDays } from './itineraries.ts';
import { withTourCode } from './code.ts';
import { createProduct, productCopy, productImages, setProductArchived } from './product.ts';
import {
  announce,
  assertCodeFree,
  loadTour,
  savedTaken,
  Tour,
  TourCode,
  tourColumns,
  type TourRow,
} from './tours.ts';

const copyLatestItinerary = async (tx: Tx, member: PluginMember, from: string, to: string) => {
  const [latest] = await tx
    .select({
      id: itineraries.id,
      notes: itineraries.notes,
      coverImageId: itineraries.coverImageId,
    })
    .from(itineraries)
    .where(eq(itineraries.tourId, from))
    .orderBy(desc(itineraries.version))
    .limit(1);

  if (!latest) return;

  const [draft] = await tx
    .insert(itineraries)
    .values({
      orgId: member.orgId,
      tourId: to,
      version: 1,
      notes: latest.notes,
      coverImageId: latest.coverImageId,
    })
    .returning({ id: itineraries.id });

  await copyDays(tx, member, latest.id, found(draft, 'The itinerary was not saved').id);
};

const copyPrices = async (tx: Tx, from: string, to: string) => {
  const rules = await tx
    .select()
    .from(priceRules)
    .where(and(eq(priceRules.tourId, from), sql`${priceRules.departureId} is null`));

  if (rules.length) {
    await tx.insert(priceRules).values(
      rules.map(({ id: _id, createdAt: _c, updatedAt: _u, ...rule }) => ({
        ...rule,
        tourId: to,
      })),
    );
  }
};

/** A copy as a draft, with its latest itinerary and its tour-level prices. */
const duplicate = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      'Copy a tour as a draft with a new core product, its latest itinerary and its tour-level prices',
  })
  .input(z.object({ id: Id, code: TourCode.optional(), name: Name }))
  .output(Tour)
  .handler(async ({ input, context: { member } }) => {
    const {
      id,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      productId,
      ...source
    } = await withOrg(member.orgId, (tx) => loadTour(tx, input.id));

    return withTourCode(
      member.orgId,
      { code: input.code, name: input.name, days: source.durationDays },
      async (code) => {
        await assertCodeFree(member.orgId, code);

        const product = await createProduct(member.orgId, {
          name: input.name,
          code,
          description: source.description,
          imageIds: await productImages(member.orgId, productId),
          currency: source.currency,
        });

        return withOrg(member.orgId, async (tx) => {
          const [copy] = await tx
            .insert(tours)
            .values({
              ...source,
              ...productCopy(product),
              code,
              name: input.name,
              status: 'draft',
              orgId: member.orgId,
              createdBy: member.userId,
            })
            .returning(tourColumns)
            .catch(savedTaken(code));

          const tour = found(copy, 'The tour was not saved');

          await announce(tx, member, 'tms.tour.created', tour);
          await copyPrices(tx, id, tour.id);
          await copyLatestItinerary(tx, member, id, tour.id);

          return tour;
        });
      },
    );
  });

/** Published needs a description, a published itinerary and an adult price. */
const missingToPublish = async (tx: Tx, tour: TourRow) => {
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
    tour.description ? null : say('a description'),
    itinerary ? null : say('a published itinerary'),
    price ? null : say('an adult price'),
  ].filter((item) => item !== null);
};

const tourToSet = (member: PluginMember, id: string, status: TourRow['status']) =>
  withOrg(member.orgId, async (tx) => {
    const tour = await loadTour(tx, id);

    if (status === 'published') {
      const missing = await missingToPublish(tx, tour);

      if (missing.length) throw conflict('To publish, the tour needs {{missing}}', { missing });
    }

    return tour;
  });

const setStatus = callsCore(PERMISSIONS.tourPublish)
  .route({
    summary:
      "Set a tour's status, archiving or restoring its core product; publishing needs a description, itinerary and adult price",
  })
  .input(z.object({ id: Id, status: z.enum(TOUR_STATUSES) }))
  .output(Tour)
  .handler(async ({ input, context: { member } }) => {
    const tour = await tourToSet(member, input.id, input.status);
    const archive = input.status === 'archived';

    if (tour.productId && archive !== (tour.status === 'archived')) {
      await setProductArchived(member.orgId, tour.productId, archive);
    }

    return withOrg(member.orgId, async (tx) => {
      const [saved] = await tx
        .update(tours)
        .set({ status: input.status })
        .where(eq(tours.id, tour.id))
        .returning(tourColumns);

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
  });

export const tourLifecycle = { duplicate, setStatus };
