import { formatMoney, formatter, toIsoDay } from 'erxes-ui';
import { getI18n } from 'react-i18next';

// Amounts are integers in the currency's smallest unit, as the API keeps them.

export const CURRENCY_CODES = Intl.supportedValuesOf('currency');

const CURRENCIES = new Set(CURRENCY_CODES);

const isCurrency = (code: string) => CURRENCIES.has(code);

const language = () => getI18n().language;

export const money = (amount: number, currency: string) =>
  isCurrency(currency)
    ? formatMoney(amount, currency, language())
    : `${formatter(language()).number(amount / 100)} ${currency}`;

// Keep the local number format and sign, using the shorter tugrik symbol in reports.
export const reportMoney = (amount: number, currency: string) => {
  const formatted = money(amount, currency);

  return currency === 'MNT' ? formatted.replace(/MNT\s*/u, '₮') : formatted;
};

export const day = (value: string) => formatter(language()).date(value);

export const dateTime = (value: Date | string) => formatter(language()).dateTime(value);

export const scheduledTime = (local: string) => `${day(local.slice(0, 10))} ${local.slice(11, 16)}`;

/** `in_progress` → `In progress`, in the UI's language. */
export const label = (value: string) => {
  if (value === 'api') return 'API';

  const text = value.replaceAll('_', ' ');

  return getI18n().t(`${text.charAt(0).toUpperCase()}${text.slice(1)}`, { ns: 'tms' });
};

/** Today and a day `days` from now, as `YYYY-MM-DD`. */
export const isoDay = (days = 0) => {
  const date = new Date();

  date.setDate(date.getDate() + days);

  return toIsoDay(date);
};

export const fullName = (person: { firstName: string; lastName: string }) =>
  [person.firstName, person.lastName].filter(Boolean).join(' ');

/** An instant as a `datetime-local` value on the member's clock. */
export const localInput = (value: Date | string | null) =>
  value ? formatter(language()).date(value, "yyyy-MM-dd'T'HH:mm") : '';
