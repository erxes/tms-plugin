// Amounts are integers in the currency's smallest unit, as the API keeps them.

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));

/** An ISO 4217 code this browser knows, such as `USD`. */
export const isCurrency = (code: string) => CURRENCIES.has(code);

/** How many minor digits a currency has: MNT 2, USD 2, JPY 0. */
const digitsOf = (currency: string) =>
  isCurrency(currency)
    ? (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2)
    : 2;

/** `150000` MNT → `₮1,500.00`; a code the browser does not know shows as text after the number. */
export const money = (amount: number, currency: string) =>
  isCurrency(currency)
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(
        amount / 10 ** digitsOf(currency),
      )
    : `${(amount / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })} ${currency}`;

/** What someone typed (`1500.5`) in the smallest unit (`150050`). */
export const toMinor = (value: string, currency: string) =>
  Math.round(Number(value || 0) * 10 ** digitsOf(currency));

/** The smallest unit as a number to type over (`150050` → `1500.5`). */
export const toMajor = (amount: number, currency: string) => amount / 10 ** digitsOf(currency);

export const day = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

export const dateTime = (value: Date | string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** `in_progress` → `In progress`. */
export const label = (value: string) => {
  if (value === 'api') return 'API';

  const text = value.replaceAll('_', ' ');

  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

/** Today and a day `days` from now, as `YYYY-MM-DD`. */
export const isoDay = (days = 0) => {
  const date = new Date();

  date.setDate(date.getDate() + days);

  return date.toISOString().slice(0, 10);
};

export const fullName = (person: { firstName: string; lastName: string }) =>
  [person.firstName, person.lastName].filter(Boolean).join(' ');

/** An instant as a `datetime-local` value on the member's clock. */
export const localInput = (value: Date | string | null) => {
  if (!value) return '';
  const date = new Date(value);

  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
