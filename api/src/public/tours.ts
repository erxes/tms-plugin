import { ORPCError } from '@orpc/server';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { onSaleAddons, PublicAddon } from '#/modules/addons/model.ts';
import { policyOf } from '#/modules/bookings/create.ts';
import { termsFor } from '#/modules/bookings/schedule.ts';
import { tours } from '#/db/schema/catalog.ts';
import { CancellationPolicy, Id, Language, pageOf, PaymentTerms } from '#/modules/shared.ts';
import { localizedDays } from '#/modules/tours/content.ts';
import { dayPicturesOf } from '#/modules/tours/dayMedia.ts';
import { wordsIn } from '#/modules/tours/pictures.ts';
import { daysOf, publishedItinerary } from '#/modules/tours/itineraries.ts';
import { PublicDay } from '#/modules/tours/daySchema.ts';
import { daysIn, toursIn } from '#/modules/translations/rows.ts';
import { Tour } from '#/modules/tours/tours.ts';
import { Paging, sold } from './catalog.ts';
import { Localized, PublicPicture, published, tourColumns } from './localize.ts';
import { readsCore } from './orpc.ts';
import { imageUrl, withProductPhotos } from './images.ts';
import { Sales, salesOf } from './sales.ts';
import { filtersOf, TourFilters } from './tourFilters.ts';
import { isEnquiryTour } from './enquiries.ts';

/** `images`: the tour's pictures, the cover first, as addresses an `<img src>` opens with no key. */
const PublicTour = Tour.omit({ createdBy: true, productId: true, kind: true })
  .extend(Localized.shape)
  .extend({
    images: z.array(z.string()),
    /** Kept for existing websites until v1 retires it; nothing writes it any more. */
    tourType: z.string().meta({
      deprecated: true,
      description:
        'Deprecated: the retired free-text type, empty for new tours. Read `scheduling` and `market`.',
    }),
  });

const CatalogLanguage = z.object({ language: Language.optional() });

const builderLanguage = (language: string | undefined) =>
  language === 'mn' || language === 'en' ? language : undefined;

const PublicListedTour = PublicTour.extend(Sales.shape);

const NO_SALES = { fromPrice: null, nextDeparture: null, departuresWithSeats: 0 };

const listTours = readsCore('catalog:read')
  .route({
    method: 'GET',
    path: '/tours',
    summary:
      'The tours this channel sells, newest first, with the price each starts from and its next departure; `total` counts every match',
    tags: ['Tours'],
  })
  .input(Paging.extend(TourFilters.shape).extend(CatalogLanguage.shape))
  .output(
    z.object({
      items: z.array(PublicListedTour),
      nextCursor: z.string().nullable(),
      total: z.int(),
    }),
  )
  .handler(async ({ input, context: { member, channelId } }) => {
    const page = await withOrg(member.orgId, async (tx) => {
      const matching = and(sold(tx, channelId), await filtersOf(tx, channelId, input));

      const rows = await tx
        .select(tourColumns)
        .from(tours)
        .where(
          and(
            matching,
            input.cursor
              ? sql`(${tours.createdAt}, ${tours.id}) < (select created_at, id from ${tours} where id = ${input.cursor})`
              : undefined,
          ),
        )
        .orderBy(desc(tours.createdAt), desc(tours.id))
        .limit(input.limit + 1);

      const [counted] = await tx.select({ total: count() }).from(tours).where(matching);

      const shown = pageOf(
        (await published(tx, member.orgId, rows, builderLanguage(input.language))).map(
          (read) => read.tour,
        ),
        input.limit,
      );

      const items = await toursIn(tx, input.language, shown.items);
      const sales = await salesOf(tx, channelId, items);

      return {
        ...shown,
        items: items.map((tour) => ({ ...tour, ...(sales.get(tour.id) ?? NO_SALES) })),
        total: counted?.total ?? 0,
      };
    });

    // Core is asked outside the transaction, and only for tours with no published pictures.
    return { ...page, items: await withProductPhotos(member.orgId, page.items) };
  });

const getTour = readsCore('catalog:read')
  .route({
    method: 'GET',
    path: '/tours/{id}',
    summary:
      'A tour with its day-by-day itinerary, the add-ons on sale with it and its payment terms',
    tags: ['Tours'],
  })
  .input(z.object({ id: Id }).extend(CatalogLanguage.shape))
  .output(
    PublicListedTour.extend({
      pictures: z.array(PublicPicture),
      itineraryCoverUrl: z.string().nullable(),
      dayPictures: z.array(PublicPicture.omit({ role: true }).extend({ dayNumber: z.int() })),
      itinerary: z.array(PublicDay.extend({ images: z.array(z.string()) })),
      addons: z.array(PublicAddon),
      /** What a booking pays by when: the channel's terms, else the tour's, else the company's. */
      paymentTerms: PaymentTerms,
      /** What a booking is sold with: the tour's cancellation policy, else the company's. */
      cancellationPolicy: CancellationPolicy,
      enquiryEligible: z.boolean(),
    }),
  )
  .handler(async ({ input, context: { member, channelId } }) => {
    const shown = await withOrg(member.orgId, async (tx) => {
      const [found] = await tx
        .select(tourColumns)
        .from(tours)
        .where(and(eq(tours.id, input.id), sold(tx, channelId)));

      if (!found) throw new ORPCError('NOT_FOUND', { message: 'No such tour' });

      const [read] = await published(tx, member.orgId, [found], builderLanguage(input.language));

      if (!read) throw new ORPCError('NOT_FOUND', { message: 'No such tour' });

      // The itinerary its published revision shows; before revisions, the latest published one.
      const itinerary =
        read.itineraryId === null
          ? undefined
          : await publishedItinerary(tx, found.id, read.itineraryId);

      const url = (fileId: string) => imageUrl(member.orgId, found.id, fileId);

      const sales = await salesOf(tx, channelId, [read.tour]);

      const days = localizedDays(
        itinerary ? await daysOf(tx, itinerary.id) : [],
        read.tour.contentLanguage,
        read.tour.language,
      );

      const [tour = read.tour] = await toursIn(tx, input.language, [read.tour]);
      const entries = await daysIn(tx, input.language, days.days);

      const dayPictures = itinerary ? await dayPicturesOf(tx, itinerary.id) : [];

      return {
        ...tour,
        dayPictures: dayPictures.map((picture) => {
          const words = wordsIn(picture, read.tour.language, read.tour.contentLanguage);

          return {
            ...words,
            dayNumber: picture.dayNumber,
            url: url(picture.fileId),
            alt: picture.decorative ? '' : words.alt,
          };
        }),
        ...(sales.get(read.tour.id) ?? NO_SALES),
        fallback: days.fellBack
          ? [...read.tour.fallback, 'itinerary' as const]
          : read.tour.fallback,
        pictures: read.pictures,
        itineraryCoverUrl: itinerary?.coverImageId ? url(itinerary.coverImageId) : null,
        itinerary: entries.map(({ imageIds, ...day }) => ({ ...day, images: imageIds.map(url) })),
        addons: await onSaleAddons(tx, found.id),
        paymentTerms: await termsFor(tx, { tourId: found.id, channelId }),
        // What a booking is sold with, so the website shows the rule the traveller will have.
        cancellationPolicy: await policyOf(tx, member.orgId, read.tour),
        enquiryEligible: isEnquiryTour(read.tour),
      };
    });

    if (shown.pictures.length) return shown;

    // No published pictures: the product's photos, as before the builder, with no words.
    const [tour] = await withProductPhotos(member.orgId, [shown]);
    const images = tour?.images ?? [];

    return {
      ...shown,
      images,
      pictures: images.map((url, index) => ({
        url,
        role: index === 0 ? ('cover' as const) : ('gallery' as const),
        alt: '',
        caption: '',
      })),
    };
  });

export const tourRoutes = { tours: { list: listTours, get: getTour } };
