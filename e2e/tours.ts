import type { Client } from '@tms/api';
import { unique } from './fixtures.ts';

/** The day `days` from today, as YYYY-MM-DD. */
export const inDays = (days: number) => {
  const date = new Date();

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
};

/** A published two-day tour, priced for adults, with one open departure of `seats`. */
export const openDeparture = async (tms: Client, seats: number, startDate = inDays(30)) => {
  const code = `E2E${unique()}`.toUpperCase();

  const tour = await tms.tours.create({
    code,
    name: `Говийн аялал ${code}`,
    durationDays: 2,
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
