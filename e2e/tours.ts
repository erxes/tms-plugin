import type { Client } from '@tms/api';
import { unique } from './fixtures.ts';

/** A 1×1 PNG: core takes it as a picture. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

export const picture = (name: string) => ({ name, mimeType: 'image/png', buffer: PIXEL });

/** The day `days` from today, as YYYY-MM-DD. */
export const inDays = (days: number) => {
  const date = new Date();

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
};

const departsOn = async (tms: Client, day: string) =>
  (await tms.departures.list({ startDate: day, limit: 1 })).items.length > 0;

/**
 * A day, from `days` ahead, on which no departure starts, nor on the day before, in the same
 * month: a calendar test's departure is then the only one on its day, whatever earlier runs
 * left in the database.
 */
export const quietDay = async (tms: Client, days = 400) => {
  for (let offset = days; offset < days + 3650; offset += 1) {
    const day = inDays(offset);
    const before = inDays(offset - 1);

    if (
      day.slice(0, 8) === before.slice(0, 8) &&
      !(await departsOn(tms, day)) &&
      !(await departsOn(tms, before))
    ) {
      return day;
    }
  }

  throw new Error('No quiet day in ten years');
};

/** A published two-day tour, priced for adults, with one open departure of `seats`. */
export const openDeparture = async (tms: Client, seats: number, startDate = inDays(30)) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Говийн аялал ${code}`,
    durationDays: 2,
    market: 'domestic',
    description: 'Элсэн манхан, хавцал, гэрт хоноглох.',
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({
    id: draft.id,
    days: [1, 2].map((dayNumber) => ({ dayNumber, title: `${dayNumber}-р өдөр` })),
  });
  await tms.itineraries.publish({ id: draft.id });
  await tms.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 1_000_000 });
  await tms.tours.setStatus({ id: tour.id, status: 'published' });

  const departure = await tms.departures.create({
    tourId: tour.id,
    startDate,
    capacity: seats,
  });

  await tms.departures.open({ id: departure.id });

  return departure;
};
