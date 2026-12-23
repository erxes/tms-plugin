import { and, eq, getTableColumns, ne, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { changedFields } from '#/db/outbox.ts';
import {
  CONTENT_LANGUAGES,
  PRICING_MODES,
  TOUR_CODE_INDEX,
  TOUR_MARKETS,
  TOUR_PRODUCT_INDEX,
  TOUR_SCHEDULINGS,
  tours,
} from '#/db/schema/catalog.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import {
  CancellationPolicy,
  conflict,
  Currency,
  found,
  Id,
  Name,
  PaymentTerms,
  Short,
  Tags,
  Text,
} from '../shared.ts';
import { checkNewValues, NewValues, storeNew } from '../properties/properties.ts';
import { copyTemplate, loadTemplate } from './templates.ts';
import { checkImages } from './images.ts';
import { withTourCode } from './code.ts';
import {
  assertFitContent,
  displayTourName,
  mayReadFitContent,
  tourListIdentity,
} from './private-content.ts';
import { announce } from './events.ts';
import {
  captureProductGallery,
  createProduct,
  productCopy,
  productImages,
  productChanges,
  updateProduct,
} from './product.ts';
import { assertCurrencyFree, assertUnpriced, checkGroup } from './guards.ts';
import { assertStillPublishable } from './publishing.ts';
import { contentLanguageOf } from '../settings/settings.ts';
import { assertUntranslated, Places, placesOf } from './words.ts';
import { keepPublished } from './revisions.ts';
import { keepListed } from '../places/uses.ts';
import { assertTourRoom } from '#/modules/tiers.ts';

// `tourType` is retired: nothing here reads or writes it.
const {
  orgId: _orgId,
  productSyncedAt: _syncedAt,
  productImageIds: _productImageIds,
  legacyProductImageIds: _legacyGallery,
  tourType: _tourType,
  ...columns
} = getTableColumns(tours);

export const tourColumns = columns;

export const Tour = createSelectSchema(tours, {
  cancellationPolicy: CancellationPolicy,
  paymentTerms: PaymentTerms.nullable(),
}).omit({
  orgId: true,
  productSyncedAt: true,
  productImageIds: true,
  legacyProductImageIds: true,
  tourType: true,
});

export const TourCode = z.string().trim().min(1).max(40);

const Fields = z.object({
  code: TourCode,
  imageIds: z.array(Id).max(20).optional(),
  name: Name,
  category: Short.optional(),
  /** Joined from `destinations` when those are given; kept for clients that send only it. */
  destination: Short.optional(),
  destinations: Places.optional(),
  contentLanguage: z.enum(CONTENT_LANGUAGES).optional(),
  summary: z.string().trim().max(500).optional(),
  highlights: Tags.optional(),
  importantInfo: Text.optional(),
  terms: Text.optional(),
  seoTitle: z.string().trim().max(70).optional(),
  seoDescription: z.string().trim().max(160).optional(),
  market: z.enum(TOUR_MARKETS).nullable().optional(),
  scheduling: z.enum(TOUR_SCHEDULINGS).optional(),
  pricingMode: z.enum(PRICING_MODES).optional(),
  durationDays: z.int().min(1).max(365),
  description: Text.optional(),
  difficulty: Short.optional(),
  minGroupSize: z.int().min(1).max(10_000).optional(),
  maxGroupSize: z.int().min(1).max(10_000).nullable().optional(),
  included: Tags.optional(),
  excluded: Tags.optional(),
  currency: Currency,
  cancellationPolicy: CancellationPolicy.optional(),
  /** Null: the organisation's terms. */
  paymentTerms: PaymentTerms.nullable().optional(),
});

export type TourRow = z.infer<typeof Tour>;

const CODE_TAKEN = 'Another tour has this code';

export const savedTaken = (code: string) => (error: unknown) => {
  const index = uniqueViolation(error);

  if (index === TOUR_CODE_INDEX) throw conflict(CODE_TAKEN, {}, { code });

  if (index === TOUR_PRODUCT_INDEX) throw conflict('Another tour has this erxes product');

  throw error;
};

export const assertCodeFree = (orgOf: string, code: string, self?: string) =>
  withOrg(orgOf, async (tx) => {
    const [other] = await tx
      .select({ id: tours.id })
      .from(tours)
      .where(and(sql`lower(${tours.code}) = lower(${code})`, self ? ne(tours.id, self) : undefined))
      .limit(1);

    if (other) throw conflict(CODE_TAKEN, {}, { code });
  });

export const loadTour = async (tx: Tx, id: string) =>
  found((await tx.select(tourColumns).from(tours).where(eq(tours.id, id)))[0], 'No such tour');

const get = reads(PERMISSIONS.view)
  .route({ summary: 'Get one tour by id' })
  .input(z.object({ id: Id }))
  .output(Tour)
  .handler(async ({ input, context: { tx, member } }) => {
    const visible = mayReadFitContent(member) ? { name: displayTourName } : tourListIdentity;

    const [tour] = await tx
      .select({ ...tourColumns, ...visible })
      .from(tours)
      .where(eq(tours.id, input.id));

    return found(tour, 'No such tour');
  });

const images = readsCore(PERMISSIONS.view)
  .route({ summary: "Get a tour's product image ids, thumbnail first" })
  .input(z.object({ id: Id }))
  .output(z.array(Id))
  .handler(async ({ input, context: { member } }) => {
    const tour = await withOrg(member.orgId, (tx) => loadTour(tx, input.id));

    return productImages(member.orgId, tour.productId);
  });

const create = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      'Create a tour and its core product, picking a free code from the name and days when none is given',
  })
  .input(
    Fields.extend({
      itineraryTemplateId: Id.optional(),
      code: TourCode.optional(),
      values: NewValues.default({}),
    }),
  )
  .output(Tour)
  .handler(
    async ({
      input: { values: patch, imageIds, itineraryTemplateId, ...typed },
      context: { member },
    }) => {
      checkGroup(typed.minGroupSize ?? 1, typed.maxGroupSize ?? null);

      await checkImages(member.orgId, imageIds ?? []);
      const values = await checkNewValues(member, 'tour', patch);

      const template = await withOrg(member.orgId, async (tx) => {
        await assertTourRoom(tx, member);

        if (!itineraryTemplateId) return;
        const plan = await loadTemplate(tx, itineraryTemplateId);

        if (plan.durationDays !== typed.durationDays)
          throw conflict('The tour and itinerary template must have the same number of days');

        return plan;
      });

      return withTourCode(
        member.orgId,
        { code: typed.code, name: typed.name, days: typed.durationDays },
        async (code) => {
          await assertCodeFree(member.orgId, code);

          const product = await createProduct(member.orgId, {
            name: typed.name,
            code,
            description: typed.description,
            ...(imageIds ? { imageIds } : {}),
            currency: typed.currency,
          });

          return withOrg(member.orgId, async (tx) => {
            await assertTourRoom(tx, member);

            const [saved] = await tx
              .insert(tours)
              .values({
                ...typed,
                ...placesOf(typed),
                contentLanguage:
                  template?.contentLanguage ??
                  typed.contentLanguage ??
                  (await contentLanguageOf(tx)),
                ...productCopy(product),
                legacyProductImageIds: product.imageIds,
                code,
                orgId: member.orgId,
                createdBy: member.userId,
              })
              .returning(tourColumns)
              .catch(savedTaken(code));

            const tour = found(saved, 'The tour was not saved');

            if (template) await copyTemplate(tx, member, tour.id, template);
            await announce(tx, member, 'tms.tour.created', tour);
            await keepListed(tx, member, tour);
            await storeNew(tx, member, 'tour', tour.id, values);

            return tour;
          });
        },
      );
    },
  );

const update = callsCore(PERMISSIONS.tourManage)
  .route({
    summary:
      'Change a tour and sync its core product; the currency changes only before it has prices or departures',
  })
  .input(Fields.partial().extend({ id: Id }))
  .output(Tour)
  .handler(async ({ input: { id, imageIds, ...fields }, context: { member } }) => {
    const recurrency = (current: TourRow) =>
      fields.currency !== undefined && fields.currency !== current.currency;

    const edited = (tour: TourRow) => ({
      id,
      description: fields.description ?? tour.description,
      durationDays: fields.durationDays ?? tour.durationDays,
      market: fields.market === undefined ? tour.market : fields.market,
      pricingMode: fields.pricingMode ?? tour.pricingMode,
      contentLanguage: fields.contentLanguage ?? tour.contentLanguage,
    });

    const repricing = (tour: TourRow) =>
      fields.pricingMode !== undefined && fields.pricingMode !== tour.pricingMode;

    const current = await withOrg(member.orgId, async (tx) => {
      const tour = await loadTour(tx, id);

      await assertFitContent(tx, member, tour.id);

      if (recurrency(tour)) await assertCurrencyFree(tx, id);

      if (repricing(tour)) await assertUnpriced(tx, id);

      if (tour.status === 'published') await assertStillPublishable(tx, tour, edited(tour));

      if (fields.contentLanguage && fields.contentLanguage !== tour.contentLanguage) {
        await assertUntranslated(tx, id, fields.contentLanguage);
      }

      return tour;
    });

    checkGroup(
      fields.minGroupSize ?? current.minGroupSize,
      fields.maxGroupSize === undefined ? current.maxGroupSize : fields.maxGroupSize,
    );

    if (fields.code !== undefined) await assertCodeFree(member.orgId, fields.code, id);

    if (imageIds && !current.productId)
      throw conflict('This tour has no linked product for its images');

    await checkImages(member.orgId, imageIds ?? []);

    if (imageIds) await captureProductGallery(member.orgId, id);
    const changes = { ...productChanges(current, fields), ...(imageIds && { imageIds }) };

    const product =
      current.productId && Object.keys(changes).length
        ? await updateProduct(member.orgId, current.productId, changes)
        : undefined;

    return withOrg(member.orgId, async (tx) => {
      if (recurrency(current) || repricing(current)) {
        await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, id)).for('update');
      }

      if (recurrency(current)) await assertCurrencyFree(tx, id);

      if (repricing(current)) await assertUnpriced(tx, id);

      // A published tour's public content waits for the next publish: keep what the public reads.
      await keepPublished(tx, member.orgId, id);

      const [saved] = await tx
        .update(tours)
        .set({ ...fields, ...placesOf(fields), ...(product && productCopy(product)) })
        .where(eq(tours.id, id))
        .returning(tourColumns)
        .catch(savedTaken(fields.code ?? ''));

      const tour = found(saved, 'No such tour');

      await keepListed(tx, member, tour);

      // Prices and itineraries may have changed since the check above.
      if (current.status === 'published') await assertStillPublishable(tx, current, tour);

      await announce(
        tx,
        member,
        'tms.tour.updated',
        tour,
        changedFields(current, { ...fields, imageIds }),
      );

      return tour;
    });
  });

export const tourProcedures = { get, images, create, update };
