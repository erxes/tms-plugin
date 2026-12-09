import type { Language } from './languages.ts';

// Dates and money as each language writes them. Pages format on the server, in their loaders, so
// the browser shows the same words it was sent, whatever its own locale data.

const LOCALES: Record<Language, string> = { mn: 'mn', en: 'en-GB' };

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

/** 28 Dec 2026, 2026 оны 12-р сарын 28. */
export const dateOf = (day: string, language: Language) =>
  new Intl.DateTimeFormat(LOCALES[language], { dateStyle: 'medium', timeZone: 'UTC' }).format(
    utc(day),
  );

/** 12-р сарын 29, without the year. */
const dayMonthMn = (day: string) =>
  new Intl.DateTimeFormat('mn', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    utc(day),
  );

/**
 * A trip's dates: 18 – 24 Jan 2027 in English; 2027 оны 1-р сарын 18–24 in Mongolian, whose own
 * range format writes months in Roman numerals.
 */
export const datesOf = (start: string, end: string, language: Language) => {
  if (start === end) return dateOf(start, language);

  if (language === 'en') {
    return new Intl.DateTimeFormat(LOCALES.en, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).formatRange(utc(start), utc(end));
  }

  if (start.slice(0, 4) !== end.slice(0, 4)) return `${dateOf(start, 'mn')} – ${dateOf(end, 'mn')}`;

  const last =
    start.slice(0, 7) === end.slice(0, 7) ? String(Number(end.slice(8))) : dayMonthMn(end);

  return `${start.slice(0, 4)} оны ${dayMonthMn(start)} – ${last}`;
};

/** December 2026, for a month written YYYY-MM. */
export const monthOf = (month: string, language: Language) =>
  new Intl.DateTimeFormat(LOCALES[language], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utc(`${month}-01`));

/** An amount in the currency's smallest unit, as TMS keeps it, in that same currency. */
export const moneyOf = (amount: number, currency: string, language: Language) => {
  const format = new Intl.NumberFormat(LOCALES[language], {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    trailingZeroDisplay: 'stripIfInteger',
  });

  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;

  return format.format(amount / 10 ** digits);
};

// An instant (a payment, a quote, an offer's end) shows in the company's time zone and names it,
// so a visitor elsewhere reads it right: 14:05 GMT+8, 14:05 (UTC).
const zoned = {
  timeZoneName: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
} as const;

/** The time of day an instant falls at, with its zone: 14:05 GMT+8. */
export const timeOf = (instant: string, language: Language, timeZone: string) =>
  new Intl.DateTimeFormat(LOCALES[language], { ...zoned, timeZone }).format(new Date(instant));

/** The day and time an instant falls at, with its zone: 8 Dec 2026, 04:29 GMT+8. */
export const momentOf = (instant: string, language: Language, timeZone: string) =>
  new Intl.DateTimeFormat(LOCALES[language], {
    ...zoned,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone,
  }).format(new Date(instant));
