import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { itineraries, TOUR_STATUSES, tours } from '#/db/schema/catalog.ts';
import { priceRules } from '#/db/schema/pricing.ts';
import { callsCore, reads } from '#/orpc.ts';
import { found, Id, Name } from '../shared.ts';
import { copyDays } from './itineraries.ts';
import { withTourCode } from './code.ts';
import { createProduct, productCopy, productImages, setProductArchived } from './product.ts';
import {
  assertArchivable,
  assertPublishable,
  assertUnpublishable,
  PublishCheck,
  publishChecks,
} from './publishing.ts';
import {
  assertCodeFree,
  loadTour,
  savedTaken,
  Tour,
  TourCode,
  tourColumns,
  type TourRow,
} from './tours.ts';
import { assertFitContent } from './private-content.ts';
import { announce } from './events.ts';
import { copyContent } from './content.ts';
import { latestRevision, publishRevision } from './revisions.ts';
import { ContentToken, reviewedTourChanged, tourReviewToken } from './review.ts';
import { assertTourRoom } from '#/modules/tiers.ts';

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

/** A copy as a draft, with its latest itinerary, tour-level prices, translations and pictures. */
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
    } = await withOrg(member.orgId, async (tx) => {
      const tour = await loadTour(tx, input.id);

      await assertFitContent(tx, member, tour.id);
      await assertTourRoom(tx, member);

      return tour;
    });

    return withTourCode(
      member.orgId,
      { code: input.code, name: input.name, days: source.durationDays },
      async (code) => {
        await assertCodeFree(member.orgId, code);

        const product = await createProduct(member.orgId, {
          name: input.name,
          code,
          description: source.kind === 'private' ? '' : source.description,
          imageIds: await productImages(member.orgId, productId),
          currency: source.currency,
        });

        return withOrg(member.orgId, async (tx) => {
          await assertTourRoom(tx, member);

          const [copy] = await tx
            .insert(tours)
            .values({
              ...source,
              description: source.kind === 'private' ? '' : source.description,
              ...productCopy(product),
              legacyProductImageIds: product.imageIds,
              code,
              name: input.name,
              status: 'draft',
              // A private trip copied is a product: its programme becomes reusable.
              kind: 'product',
              orgId: member.orgId,
              createdBy: member.userId,
            })
            .returning(tourColumns)
            .catch(savedTaken(code));

          const tour = found(copy, 'The tour was not saved');

          await announce(tx, member, 'tms.tour.created', tour);
          await copyPrices(tx, id, tour.id);
          await copyLatestItinerary(tx, member, id, tour.id);
          await copyContent(tx, member, id, tour.id);

          return tour;
        });
      },
    );
  });

const tourToSet = (
  member: PluginMember,
  id: string,
  status: TourRow['status'],
  reviewToken?: string,
) =>
  withOrg(member.orgId, async (tx) => {
    const tour = await loadTour(tx, id);

    await assertFitContent(tx, member, tour.id);

    if (status === 'published' && !reviewToken) await assertPublishable(tx, tour);

    if (status === 'archived' && tour.status !== 'archived') await assertArchivable(tx, tour.id);

    if (status === 'draft' && tour.status === 'published') await assertUnpublishable(tx, tour.id);

    return tour;
  });

const setStatus = callsCore(PERMISSIONS.tourPublish)
  .route({
    summary:
      "Set a tour's status, archiving or restoring its core product; publishing needs what tours.publishCheck lists, archiving needs its departures finished or cancelled",
  })
  .input(z.object({ id: Id, status: z.enum(TOUR_STATUSES), reviewToken: ContentToken.optional() }))
  .output(Tour)
  .handler(async ({ input, context: { member } }) => {
    const tour = await tourToSet(member, input.id, input.status, input.reviewToken);
    const archive = input.status === 'archived';

    if (input.status === 'published' && input.reviewToken && tour.status === 'archived')
      throw reviewedTourChanged();

    if (tour.productId && archive !== (tour.status === 'archived')) {
      await setProductArchived(member.orgId, tour.productId, archive);
    }

    return withOrg(member.orgId, async (tx) => {
      await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, tour.id)).for('update');

      const current = await loadTour(tx, tour.id);

      if (current.status === input.status) {
        if (input.status === 'published' && input.reviewToken) {
          const last = await latestRevision(tx, tour.id);

          if (
            !last ||
            input.reviewToken !== tourReviewToken(last.version, last.content, last.itineraryId)
          )
            throw reviewedTourChanged();
        }

        return current;
      }

      if (input.status === 'published') {
        if (input.reviewToken && current.status === 'archived') throw reviewedTourChanged();

        await assertPublishable(tx, current);
      }

      const [saved] = await tx
        .update(tours)
        .set({ status: input.status })
        .where(eq(tours.id, tour.id))
        .returning(tourColumns);

      // Publishing makes the tour's content as it is now the public's: a new revision. Earlier
      // revisions stay; unpublishing and archiving keep them for reference.
      if (input.status === 'published') {
        await publishRevision(tx, member, tour.id, input.reviewToken);
      }

      return found(saved, 'No such tour');
    });
  });

/** What publishing the tour needs, each with whether the tour has it. */
const publishCheck = reads(PERMISSIONS.view)
  .route({
    summary:
      'What a tour needs before it is published (description, market, an itinerary covering every day, an adult or group price unless priced on request), each met or not',
  })
  .input(z.object({ id: Id }))
  .output(z.array(PublishCheck))
  .handler(async ({ input, context: { tx } }) => publishChecks(tx, await loadTour(tx, input.id)));

export const tourLifecycle = { duplicate, setStatus, publishCheck };
