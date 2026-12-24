import { describe, expect, it } from 'vite-plus/test';
import { GOBI, GOBI_HOST, STEPPE_HOST, sitesUnderTest } from './harness.ts';
import { type Call, visit } from './stand-ins.ts';

// What pages make of what TMS gives: menus that point only at pages with something on them, a
// tour's days that open only onto words, and a tour's size said only when it means something.

const day = (dayNumber: number, title: string, description = '') => ({
  dayNumber,
  title,
  description,
  location: '',
  startTime: null,
  endTime: null,
  activities: [],
  meals: [],
  accommodation: '',
  transport: '',
});

const TOUR = {
  id: 'dunes',
  name: 'Dune days',
  summary: 'Three days in the dunes.',
  destinations: [],
  category: '',
  durationDays: 3,
  market: 'inbound',
  scheduling: 'scheduled',
  pricingMode: 'per_person',
  currency: 'MNT',
  images: [],
  pictures: [],
  fromPrice: null,
  nextDeparture: null,
  departuresWithSeats: 0,
  description: 'Sand, stars and camels.',
  highlights: [],
  included: [],
  excluded: [],
  importantInfo: '',
  terms: '',
  difficulty: '',
  minGroupSize: 1,
  maxGroupSize: null,
  cancellationPolicy: [],
  paymentTerms: { depositKind: 'percent', deposit: 0, balanceDaysBefore: 0, installments: 0 },
  seoTitle: '',
  seoDescription: '',
  language: 'en',
  contentLanguage: 'en',
  fallback: [],
  // Day 1 and 2 have a title only, and it says no more than "Day 1"; day 3 has words.
  itinerary: [day(1, 'Day 1'), day(2, '2-р өдөр'), day(3, 'Into the dunes', 'Camels at sunset.')],
};

const facets = (
  destinations: { value: string; count: number; picture: null; description: string }[],
) => ({
  total: 1,
  destinations,
  categories: [],
  markets: [],
  months: [],
  durationDays: null,
});

/** Gobi's tours go to the Gobi; Steppe's name nowhere. */
const routes = ({ path, company }: Call) => {
  if (path === `/portal/v1/tours/${TOUR.id}`) return { status: 200, body: TOUR };

  if (path === '/portal/v1/tours/facets') {
    const places =
      company === GOBI
        ? [{ value: 'Gobi', count: 1, picture: null, description: 'Dunes and canyons.' }]
        : [];

    return { status: 200, body: facets(places) };
  }

  return undefined;
};

const { at } = sitesUnderTest(routes);

describe('a page’s title', () => {
  it('is in the page’s language', async () => {
    const english = await visit(at.direct, GOBI_HOST, `/en/tours/${TOUR.id}/enquiry`);
    const mongolian = await visit(at.direct, GOBI_HOST, `/mn/tours/${TOUR.id}/enquiry`);

    expect(english.text).toMatch(/<title>Tour enquiry/);
    expect(mongolian.text).toMatch(/<title>Аяллын хүсэлт/);
  });
});

describe('the menus', () => {
  it('show Destinations only when the company’s tours go somewhere', async () => {
    const gobi = await visit(at.direct, GOBI_HOST, '/en');
    const steppe = await visit(at.direct, STEPPE_HOST, '/en');

    expect(gobi.text).toContain('href="/en/destinations"');
    expect(steppe.text).not.toContain('href="/en/destinations"');
    // The page itself still answers, for an old link.
    expect((await visit(at.direct, STEPPE_HOST, '/en/destinations')).status).toBe(200);
  });

  it('show each destination with its own words', async () => {
    const page = await visit(at.direct, GOBI_HOST, '/en/destinations');

    expect(page.text).toContain('Dunes and canyons.');
  });
});

describe('a tour’s days', () => {
  it('open only onto words, and say "Day 1" once', async () => {
    const page = await visit(at.direct, GOBI_HOST, `/en/tours/${TOUR.id}`);
    // The days as rendered, not the page's data after them.
    const from = page.text.indexOf('Day by day');
    const itinerary = page.text.slice(from, page.text.indexOf('</section>', from));

    expect(page.status).toBe(200);
    // One day opens: the one with words.
    expect(itinerary.match(/<details/g)).toHaveLength(1);
    expect(itinerary).toContain('Camels at sunset.');
    expect(itinerary).toContain('Into the dunes');
    // A title that repeats the day's label, in any language, shows as the label alone.
    expect(itinerary.match(/>Day 1</g)).toHaveLength(1);
    expect(itinerary).not.toContain('2-р өдөр');
    expect(itinerary.match(/>Day 2</g)).toHaveLength(1);
    // A tour open to any group says nothing about its size.
    expect(page.text).not.toContain('Group size');
  });
});
