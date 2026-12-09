import { ORPCError } from '@orpc/client';
import type { SiteRequest } from '../context.ts';
import { dateOf, moneyOf, timeOf } from '../format.ts';
import type { Language } from '../languages.ts';
import { logger } from '../../server/logger.ts';
import type { Counts } from './jar.server.ts';

// What the checkout shows of TMS's answers, written out on the server: a price as TMS quoted it
// (never added up here), the seats held and until when, and why a step could not go on.

type Tms = SiteRequest['tms'];

type Quote = Awaited<ReturnType<Tms['quotes']['create']>>;

export type PassengerType = 'adult' | 'child' | 'infant';

/** The words TMS gives a price line when its rule has no label of its own. */
const PLAIN_LABELS = new Set(['Adult', 'Child', 'Infant', 'Group', 'Single supplement']);

export interface QuoteLine {
  /** `fare` for the travellers of a type, or the group; `single` for single-room supplements. */
  kind: 'fare' | 'single';
  passengerType: PassengerType | 'group';
  /** The company's own name for the price, when its rule has one. */
  label: string | null;
  quantity: number;
  unit: string;
  amount: string;
}

export interface QuoteView {
  /** TMS's total in the currency's smallest unit: what the visitor accepts, never computed here. */
  total: number;
  currency: string;
  totalText: string;
  perGroup: boolean;
  lines: QuoteLine[];
  discount: string | null;
  quotedAt: string;
  /** The time TMS priced it, in the company's time zone. */
  quotedAtText: string;
  /** What would be due by when if booked now; empty when all of it is due at booking. */
  schedule: QuoteDue[];
}

export interface QuoteDue {
  kind: 'deposit' | 'installment' | 'balance';
  amount: string;
  date: string;
}

const typeOf = (value: string): QuoteLine['passengerType'] =>
  value === 'child' || value === 'infant' || value === 'group' ? value : 'adult';

/** TMS's quote, line by line; a line on the rule a fare line used before it is its supplement. */
export const quoteView = (quote: Quote, language: Language, timeZone: string): QuoteView => {
  const money = (amount: number) => moneyOf(amount, quote.currency, language);
  const seen = new Set<string>();

  return {
    total: quote.total,
    currency: quote.currency,
    totalText: money(quote.total),
    perGroup: quote.pricingMode === 'per_group',
    lines: quote.lines.map((line) => {
      const rule = `${line.ruleId} ${line.passengerType}`;
      const kind = seen.has(rule) ? 'single' : 'fare';

      seen.add(rule);

      return {
        kind,
        passengerType: typeOf(line.passengerType),
        label: kind === 'fare' && !PLAIN_LABELS.has(line.label) ? line.label : null,
        quantity: line.quantity,
        unit: money(line.unitPrice),
        amount: money(line.amount),
      };
    }),
    discount: quote.discount > 0 ? money(quote.discount) : null,
    quotedAt: quote.quotedAt,
    quotedAtText: timeOf(quote.quotedAt, language, timeZone),
    // TMS plans the rows from the terms; one row means it is all due when booked.
    schedule:
      quote.schedule.length > 1
        ? quote.schedule.map((row) => ({
            kind: row.kind,
            amount: money(row.amount),
            date: dateOf(row.dueDate, language),
          }))
        : [],
  };
};

/** The travellers as TMS prices them: adults, then children, then infants. */
export const mixOf = (counts: Counts, singleRooms: boolean[] = []) =>
  [
    ...Array.from({ length: counts.adults }, () => 'adult' as const),
    ...Array.from({ length: counts.children }, () => 'child' as const),
    ...Array.from({ length: counts.infants }, () => 'infant' as const),
  ].map((passengerType, at) => ({
    passengerType,
    // A single room asked for pays the supplement; anyone else shares a twin.
    roomType: singleRooms[at] ? ('single' as const) : ('twin' as const),
  }));

/**
 * Why a checkout step stopped, in words the page has for each. `offline` is the browser's own: no
 * answer reached it, so it can't know what the server did, and a retry is safe.
 */
export type Problem =
  | 'seats'
  | 'holdExpired'
  | 'priceChanged'
  | 'priceOnRequest'
  | 'noPrice'
  | 'gone'
  | 'invalid'
  | 'failed'
  | 'offline'
  | 'retryMismatch'
  | 'unrecovered';

const codeOf = (error: unknown) => {
  if (!(error instanceof ORPCError)) return null;

  const data: unknown = error.data;
  const code = typeof data === 'object' && data !== null && 'code' in data ? data.code : null;

  return { status: error.status, code: typeof code === 'string' ? code : null };
};

/**
 * What a refused or failed call means to the visitor. Network trouble and TMS's own failures are
 * logged with the step, never with a key, and answer `failed`: trying again is safe.
 */
export const problemOf = (
  error: unknown,
  step: 'quote' | 'hold' | 'book' | 'pay',
  site: string,
): Problem => {
  const refused = codeOf(error);

  if (refused?.code === 'PRICE_ON_REQUEST') return 'priceOnRequest';

  if (refused?.code === 'BOOKING_RETRY_MISMATCH') return 'retryMismatch';

  if (refused?.status === 404) return 'gone';

  if (refused?.status === 409) {
    if (step === 'quote') return 'noPrice';

    return step === 'hold' ? 'seats' : 'holdExpired';
  }

  if (refused?.status === 400) return 'invalid';

  logger.error({ err: error, site, step }, 'TMS did not answer the checkout');

  return 'failed';
};
