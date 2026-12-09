/** A synthetic tour for the website tests: its words in both languages, pricing and dates. */
export interface TourSpec {
  key: string;
  mn: string;
  en: string;
  contentLanguage: 'mn' | 'en';
  summary: { mn: string; en: string };
  description: string;
  durationDays: number;
  market: 'inbound' | 'outbound' | 'domestic';
  scheduling: 'scheduled' | 'on_request';
  pricingMode: 'per_person' | 'per_group' | 'on_request';
  /** In the currency's smallest unit. */
  amount?: number;
  currency: string;
  destinations: string[];
  category: string;
  highlights: string[];
  included: string[];
  excluded: string[];
  importantInfo: string;
  terms: string;
  pictures: string[];
  days: {
    title: string;
    description: string;
    meals?: string[];
    accommodation?: string;
    transport?: string;
    /** The day's words in the tour's other language, as members write them. */
    translations?: { en?: { title?: string; description?: string } };
  }[];
  departures: { inDays: number; capacity: number; full?: boolean; closed?: boolean }[];
}

const nights = (count: number, place: string, title: string) =>
  Array.from({ length: count }, (_, index) => ({
    title: `${title} ${index + 1}`,
    description: `${place}: a full day with the group and the guide.`,
    meals: ['breakfast', 'lunch', 'dinner'],
    accommodation: 'Ger camp',
  }));

export const GOBI_TOURS: TourSpec[] = [
  {
    key: 'dunes',
    mn: 'Говийн элсэн манхан',
    en: 'Gobi sand dunes',
    contentLanguage: 'mn',
    summary: {
      mn: 'Хонгорын элс, Ёлын ам, гэр бүлийн малчинтай танилцах таван өдөр.',
      en: 'Five days of singing dunes, ice canyons and a herding family.',
    },
    description:
      'Хонгорын элсэнд нар жаргахыг харж, Ёлын амаар алхана.\n\nМалчин айлд хонож, тэмээ унана.',
    durationDays: 5,
    market: 'inbound',
    scheduling: 'scheduled',
    pricingMode: 'per_person',
    amount: 240_000_000,
    currency: 'MNT',
    destinations: ['Gobi', 'Khongoryn Els'],
    category: 'Adventure',
    highlights: ['Хонгорын элс', 'Ёлын ам', 'Тэмээ унах'],
    included: ['Хөтөч', 'Хоол', 'Унаа'],
    excluded: ['Нислэг', 'Даатгал'],
    importantInfo: 'Шөнө хүйтэн байдаг тул дулаан хувцас авчирна уу.',
    terms: 'Захиалга урьдчилгаа төлбөрөөр баталгаажна.',
    pictures: ['dunes', 'mountains', 'steppe'],
    days: [
      {
        title: 'Улаанбаатараас Даланзадгад',
        description: 'Өглөө нисэж, говь руу хөдөлнө.',
        meals: ['lunch', 'dinner'],
        accommodation: 'Ger camp',
        transport: '4x4',
        translations: {
          en: {
            title: 'Ulaanbaatar to Dalanzadgad',
            description: 'Fly south in the morning, then drive into the Gobi.',
          },
        },
      },
      ...nights(3, 'Говь', 'Говьд'),
      {
        title: 'Улаанбаатар руу буцах',
        description: 'Үдээс өмнө нисэж буцна.',
        meals: ['breakfast'],
      },
    ],
    departures: [
      { inDays: 30, capacity: 12 },
      { inDays: 45, capacity: 1, full: true },
      { inDays: 75, capacity: 12, closed: true },
      { inDays: 100, capacity: 3 },
    ],
  },
  {
    key: 'lake',
    mn: 'Хөвсгөл нуурын аялал',
    en: 'Lake Khuvsgul by boat',
    contentLanguage: 'mn',
    summary: {
      mn: 'Бүлгээрээ долоо хоног Хөвсгөл нуурын эрэг дагуу.',
      en: 'A week along the shore of Lake Khuvsgul, for your own group.',
    },
    description: 'Цаатан айлд зочилж, нуураар завиар аялна.',
    durationDays: 7,
    market: 'domestic',
    scheduling: 'scheduled',
    pricingMode: 'per_group',
    amount: 900_000_000,
    currency: 'MNT',
    destinations: ['Khuvsgul'],
    category: 'Nature',
    highlights: ['Завиар аялах', 'Цаатан айл'],
    included: ['Завь', 'Майхан'],
    excluded: ['Хувийн зардал'],
    importantInfo: '',
    terms: '',
    pictures: ['lake', 'forest'],
    days: nights(7, 'Хөвсгөл', 'Нуурын эрэгт'),
    departures: [{ inDays: 50, capacity: 8 }],
  },
  {
    key: 'altai',
    mn: 'Алтайн бүргэдчид',
    en: 'Altai eagle hunters',
    contentLanguage: 'mn',
    summary: {
      mn: 'Бүргэдчидтэй хамт өнгөрөөх найман өдөр, хугацаа, үнийг тохирно.',
      en: 'Eight days with the eagle hunters, on dates and a price you agree.',
    },
    description: 'Баян-Өлгийн бүргэдчидтэй хамт амьдарна.',
    durationDays: 8,
    market: 'inbound',
    scheduling: 'on_request',
    pricingMode: 'on_request',
    currency: 'MNT',
    destinations: ['Bayan-Ulgii'],
    category: 'Culture',
    highlights: ['Бүргэдийн наадам'],
    included: [],
    excluded: [],
    importantInfo: '',
    terms: '',
    pictures: ['mountains'],
    days: nights(8, 'Алтай', 'Бүргэдчидтэй'),
    departures: [],
  },
];

export const STEPPE_TOURS: TourSpec[] = [
  {
    key: 'trek',
    mn: 'Тал нутгаар морин аялал',
    en: 'Horse trek across the steppe',
    contentLanguage: 'en',
    summary: {
      mn: 'Хустайн нуруу, Орхоны хөндийгөөр морин аялал.',
      en: 'Ride through Khustai and the Orkhon valley with nomad guides.',
    },
    description: 'Six days in the saddle, nights in a ger.\n\nNo riding experience needed.',
    durationDays: 6,
    market: 'inbound',
    scheduling: 'scheduled',
    pricingMode: 'per_person',
    amount: 129_900,
    currency: 'USD',
    destinations: ['Khustai', 'Orkhon Valley'],
    category: 'Riding',
    highlights: ['Wild Takhi horses', 'Orkhon waterfall'],
    included: ['Horses and guides', 'All meals'],
    excluded: ['Flights'],
    importantInfo: 'Bring a hat and sunscreen.',
    terms: 'A deposit secures your place.',
    pictures: ['steppe', 'forest'],
    days: nights(6, 'The steppe', 'Riding day'),
    departures: [
      { inDays: 35, capacity: 10 },
      { inDays: 65, capacity: 10 },
    ],
  },
  {
    key: 'city',
    mn: 'Улаанбаатар хотын аялал',
    en: 'Ulaanbaatar city break',
    contentLanguage: 'en',
    summary: {
      mn: 'Нийслэлийн музей, хийдээр гурван өдөр.',
      en: 'Three days of the capital’s museums and monasteries.',
    },
    description: 'Museums, Gandan monastery and an evening concert.',
    durationDays: 3,
    market: 'inbound',
    scheduling: 'scheduled',
    pricingMode: 'per_person',
    amount: 45_000,
    currency: 'USD',
    destinations: ['Ulaanbaatar'],
    category: 'City',
    highlights: ['Gandan monastery'],
    included: ['Hotel'],
    excluded: [],
    importantInfo: '',
    terms: '',
    pictures: ['city'],
    days: nights(3, 'Ulaanbaatar', 'City day').map((day) => ({ ...day, accommodation: 'Hotel' })),
    departures: [{ inDays: 20, capacity: 1, full: true }],
  },
  {
    // No pictures yet: the page shows the company's colours, with nothing to press.
    key: 'camp',
    mn: 'Гэр баазын амралт',
    en: 'Ger camp weekend',
    contentLanguage: 'en',
    summary: {
      mn: 'Хотын ойролцоох гэр баазад хоёр өдөр.',
      en: 'Two quiet days at a ger camp near the city.',
    },
    description: 'A weekend in a ger camp, an hour from the capital.',
    durationDays: 2,
    market: 'inbound',
    scheduling: 'scheduled',
    pricingMode: 'per_person',
    amount: 15_000,
    currency: 'USD',
    destinations: ['Ulaanbaatar'],
    category: 'City',
    highlights: [],
    included: ['Ger', 'Meals'],
    excluded: [],
    importantInfo: '',
    terms: '',
    pictures: [],
    days: nights(2, 'The camp', 'Camp day'),
    departures: [{ inDays: 50, capacity: 8 }],
  },
];
