import { currencyDigits, type Invoice } from '@erxes/core-contract';
import { ORPCError } from '@orpc/client';
import { core } from '#/core.ts';
import { conflict } from '../shared.ts';

// When no connected gateway takes the booking's currency (a USD tour, a Golomt
// merchant that only takes MNT), the invoice is made in the organisation's own
// currency at the rate in force on Settings › Exchange rates. The booking, its
// payments and refunds stay in the booking's currency: amounts core reports on
// such an invoice are converted back by the same rate, from the amounts kept
// with the payment.

/** What a payment kept of its invoice when that invoice is in another currency. */
export type FxOf = {
  amount: number;
  invoiceCurrency: string | null;
  invoiceAmount: number | null;
  exchangeRate: number | null;
};

/** The invoice's amount `x` in the booking's currency; the whole invoice is exactly the payment. */
export const toBooking = (payment: FxOf, x: number, round = Math.round) => {
  if (payment.invoiceAmount === null) return x;

  if (x === payment.invoiceAmount) return payment.amount;

  return round((x * payment.amount) / payment.invoiceAmount);
};

/** The booking-currency amount `x` in the invoice's currency; the whole payment is exactly the invoice. */
export const toInvoice = (payment: FxOf, x: number) => {
  if (payment.invoiceAmount === null) return x;

  if (x === payment.amount) return payment.invoiceAmount;

  return Math.round((x * payment.invoiceAmount) / payment.amount);
};

/** Whether `invoice` still reads in the other currency its payment was invoiced in. */
export const inInvoiceCurrency = (payment: FxOf, invoice: Pick<Invoice, 'currency'>) =>
  payment.invoiceCurrency !== null && invoice.currency === payment.invoiceCurrency;

/**
 * The invoice as the booking sees it: its amounts in `currency`, the booking's. A refundable
 * amount rounds down, so refunding all of it never asks core for more than it holds.
 */
export const inBookingCurrency = (invoice: Invoice, payment: FxOf, currency: string): Invoice => {
  if (!inInvoiceCurrency(payment, invoice)) return invoice;

  return {
    ...invoice,
    currency,
    amount: toBooking(payment, invoice.amount),
    paidAmount: invoice.paidAmount === null ? null : toBooking(payment, invoice.paidAmount),
    refundedAmount: toBooking(payment, invoice.refundedAmount),
    refundable: {
      ...invoice.refundable,
      amount: toBooking(payment, invoice.refundable.amount, Math.floor),
    },
  };
};

/**
 * What a payment keeps of an invoice in another currency than the booking's: the rate is read
 * back from the amounts, so an invoice core returns for a retried ask is kept the same way.
 */
const fxOf = (invoice: Pick<Invoice, 'currency' | 'amount'>, currency: string, amount: number) =>
  invoice.currency === currency
    ? undefined
    : {
        invoiceCurrency: invoice.currency,
        invoiceAmount: invoice.amount,
        exchangeRate:
          invoice.amount /
          amount /
          10 ** (currencyDigits(invoice.currency) - currencyDigits(currency)),
      };

/** Converts minor units of one currency into minor units of another at `rate`. */
const convert = (amount: number, from: string, to: string, rate: number) =>
  Math.round(amount * rate * 10 ** (currencyDigits(to) - currencyDigits(from)));

const isCurrencyRefused = (error: unknown) =>
  error instanceof ORPCError && error.code === 'CURRENCY_NOT_SUPPORTED';

/** The rate core has in force today for `currency` against the organisation's own currency. */
const rateFor = async (orgId: string, currency: string) => {
  const found = await core.forOrg(orgId).exchangeRates.getActiveRate({
    date: new Date().toISOString(),
    rateCurrency: currency,
  });

  if (!found || found.mainCurrency === currency || !(found.rate > 0)) {
    throw conflict(
      'No payment gateway takes {{currency}}, and there is no exchange rate to invoice it in another currency. Add one in Settings › Exchange rates.',
      { currency },
    );
  }

  return found;
};

const formatted = (amount: number, currency: string) => {
  const digits = currencyDigits(currency);

  return `${(amount / 10 ** digits).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} ${currency}`;
};

/** One ask for an invoice: `note` and `original` say what a converted one was worth. */
export interface InvoiceAsk {
  currency: string;
  amount: number;
  note: string;
  original: { currency: string; amount: number; exchangeRate: number } | Record<string, never>;
}

/**
 * Core's invoice for `amount` of `currency`, made by `create`. When no gateway takes `currency`,
 * the invoice is in the organisation's own at today's rate, and `fx` says what the payment keeps
 * of it. The second ask keeps the `dedupeKey`: core refused the first before saving it.
 */
export const invoiceInPayable = async (
  orgId: string,
  currency: string,
  amount: number,
  create: (ask: InvoiceAsk) => Promise<Invoice>,
) => {
  try {
    const invoice = await create({ currency, amount, note: '', original: {} });

    return { invoice, fx: fxOf(invoice, currency, amount) };
  } catch (error) {
    if (!isCurrencyRefused(error)) throw error;
  }

  const { rate, mainCurrency } = await rateFor(orgId, currency);

  const invoice = await create({
    currency: mainCurrency,
    amount: convert(amount, currency, mainCurrency, rate),
    // "Tour booking B-12 (1,200.00 USD at 3,460)"
    note: ` (${formatted(amount, currency)} at ${rate.toLocaleString('en-US')})`,
    original: { currency, amount, exchangeRate: rate },
  });

  return { invoice, fx: fxOf(invoice, currency, amount) };
};
