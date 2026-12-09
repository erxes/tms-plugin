import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { APIRequestContext } from '@playwright/test';
import type { Client } from '@tms/api';
import { coreClient, unique } from '../../e2e/fixtures.ts';
import type { TourSpec } from './catalogue.ts';

// A synthetic tour made as the office makes one: words in both languages, pictures uploaded to
// core, a published itinerary, its price and departures, listed on the website's channel.

const PICTURES = resolve(import.meta.dirname, 'pictures');

const inDays = (days: number) => {
  const date = new Date();

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
};

/** A picture uploaded to core's file storage, as the tour builder uploads one. */
const uploaded = async (context: APIRequestContext, core: string, name: string) => {
  const bytes = readFileSync(resolve(PICTURES, `${name}.jpg`));
  const files = coreClient(context, core).files;

  const { file, upload } = await files.createUpload({
    name: `${name}.jpg`,
    contentType: 'image/jpeg',
    size: bytes.length,
  });

  await context.fetch(new URL(upload.url, core).toString(), {
    method: upload.method,
    headers: upload.headers,
    data: bytes,
  });
  await files.complete({ id: file.id });

  return file.id;
};

const wordsOf = (spec: TourSpec, language: 'mn' | 'en') => ({
  name: spec[language],
  summary: spec.summary[language],
});

const addPictures = async (
  context: APIRequestContext,
  core: string,
  tms: Client,
  tourId: string,
  spec: TourSpec,
) => {
  for (const name of spec.pictures) {
    await tms.media.add({
      tourId,
      fileId: await uploaded(context, core, name),
      altMn: `${spec.mn}: ${name}`,
      altEn: `${spec.en}: ${name}`,
      captionMn: spec.mn,
      captionEn: spec.en,
    });
  }
};

const addDepartures = async (tms: Client, tourId: string, spec: TourSpec) => {
  for (const departure of spec.departures) {
    const made = await tms.departures.create({
      tourId,
      startDate: inDays(departure.inDays),
      capacity: departure.capacity,
    });

    await tms.departures.open({ id: made.id });

    if (departure.full) {
      await tms.bookings.create({
        departureId: made.id,
        contactName: 'Seat holder',
        contactEmail: `holder-${unique()}@example.test`,
        passengers: Array.from({ length: departure.capacity }, (_, index) => ({
          firstName: `Holder ${index + 1}`,
        })),
      });
    }

    if (departure.closed) await tms.departures.close({ id: made.id });
  }
};

/** The tour, published and on sale on the channel. */
export const publishTour = async (
  context: APIRequestContext,
  core: string,
  tms: Client,
  channelId: string,
  spec: TourSpec,
) => {
  const other = spec.contentLanguage === 'mn' ? 'en' : 'mn';

  const tour = await tms.tours.create({
    code: `S${unique()}`.toUpperCase(),
    ...wordsOf(spec, spec.contentLanguage),
    contentLanguage: spec.contentLanguage,
    description: spec.description,
    durationDays: spec.durationDays,
    market: spec.market,
    scheduling: spec.scheduling,
    pricingMode: spec.pricingMode,
    currency: spec.currency,
    destinations: spec.destinations,
    category: spec.category,
    highlights: spec.highlights,
    included: spec.included,
    excluded: spec.excluded,
    importantInfo: spec.importantInfo,
    terms: spec.terms,
    maxGroupSize: 12,
    cancellationPolicy: [
      { daysBefore: 30, refundPercent: 100 },
      { daysBefore: 7, refundPercent: 50 },
    ],
  });

  await tms.tourContent.saveTranslation({
    tourId: tour.id,
    language: other,
    ...wordsOf(spec, other),
  });
  await addPictures(context, core, tms, tour.id, spec);

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({
    id: draft.id,
    days: spec.days.map((day, index) => ({ dayNumber: index + 1, ...day })),
  });
  await tms.itineraries.publish({ id: draft.id });

  if (spec.amount) {
    await tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: spec.amount });
  }

  await tms.tours.setStatus({ id: tour.id, status: 'published' });
  await tms.tours.publishChanges({ id: tour.id }).catch(() => undefined);
  await tms.listings.save({ channelId, tourId: tour.id });
  await addDepartures(tms, tour.id, spec);

  return { id: tour.id, key: spec.key, mn: spec.mn, en: spec.en, pricingMode: spec.pricingMode };
};
