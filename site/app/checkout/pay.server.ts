import { ORPCError } from '@orpc/client';
import { data } from 'react-router';
import { z } from 'zod';
import type { SiteRequest } from '../context.ts';
import { moneyOf } from '../format.ts';
import type { Language } from '../languages.ts';
import { type Problem, problemOf } from './views.server.ts';

// Paying a booking, as a guest with its key or signed in by its number: the visitor picks the way,
// TMS opens the invoice or gives the bank account, and nothing here marks a booking paid.

const Part = z.enum(['deposit', 'balance']);

const PayIntent = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('pay'), part: Part, gatewayId: z.string().min(1).max(100) }),
  z.object({ intent: z.literal('transfer'), part: Part }),
]);

export type PayAnswer =
  | {
      ok: true;
      online: {
        amount: string;
        qrImage: string | null;
        shortUrl: string | null;
        links: { name: string; logo: string | null; link: string }[];
      };
    }
  | {
      ok: true;
      transfer: {
        bankName: string;
        accountNumber: string;
        recipient: string;
        reference: string;
        amount: string;
        /** The amount as a bank's app takes it: major units, no grouping (`9000000`). */
        plainAmount: string;
        currency: string;
      };
    }
  | { ok: false; problem: Problem | 'nothingDue' };

const https = (link: string | null) => (link && /^https?:\/\//.test(link) ? link : null);

/** Schemes a link may never open: they run code or read files, not a bank's app. */
const UNSAFE = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:']);

/** A bank app's link (its own scheme) or a web page; nothing that runs code here. */
const appLink = (link: string) => {
  try {
    return UNSAFE.has(new URL(link).protocol) ? null : link;
  } catch {
    // Not a link at all: the bank's list carried something else, so it isn't shown.
    return null;
  }
};

type Part = z.infer<typeof Part>;

/** An amount in the currency's smallest unit as plain major units: 900000000 MNT is `9000000`. */
const plainOf = (amount: number, currency: string) => {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;

  return (amount / 10 ** digits).toFixed(digits);
};

interface Transfer {
  bankName: string;
  bankNameMn: string;
  accountNumber: string;
  recipient: string;
  reference: string;
  amount: number;
  currency: string;
}

interface Invoice {
  amount: number;
  qrImage: string | null;
  shortUrl: string | null;
  links: { name: string; logo: string | null; link: string }[];
}

/** How this booking is paid through TMS: by its guest key, or as the signed-in traveller's. */
export interface PayOps {
  currency: () => Promise<string>;
  transfer: (part: Part) => Promise<Transfer>;
  pay: (part: Part, gatewayId: string, returnUrl: string) => Promise<Invoice>;
  /** Where a card page sends the payer back: this booking's page on this site. */
  back: string;
}

/**
 * Pays by the way the visitor picked. TMS keeps one open invoice for the same part and amount, so a
 * second press shows the first invoice again; nothing here marks the booking paid.
 */
export const payWith = async (
  visit: SiteRequest,
  request: Request,
  language: Language,
  ops: PayOps,
) => {
  const asked = PayIntent.safeParse(await request.json().catch(() => null));

  if (!asked.success) return data<PayAnswer>({ ok: false, problem: 'invalid' });

  try {
    const currency = await ops.currency();

    if (asked.data.intent === 'transfer') {
      const account = await ops.transfer(asked.data.part);

      return data<PayAnswer>({
        ok: true,
        transfer: {
          bankName: language === 'mn' ? account.bankNameMn || account.bankName : account.bankName,
          accountNumber: account.accountNumber,
          recipient: account.recipient,
          reference: account.reference,
          amount: moneyOf(account.amount, account.currency, language),
          plainAmount: plainOf(account.amount, account.currency),
          currency: account.currency,
        },
      });
    }

    const invoice = await ops.pay(asked.data.part, asked.data.gatewayId, ops.back);

    return data<PayAnswer>({
      ok: true,
      online: {
        amount: moneyOf(invoice.amount, currency, language),
        qrImage: invoice.qrImage,
        shortUrl: https(invoice.shortUrl),
        links: invoice.links.flatMap((link) =>
          appLink(link.link) ? [{ ...link, logo: https(link.logo) }] : [],
        ),
      },
    });
  } catch (error) {
    if (error instanceof ORPCError && error.status === 409) {
      return data<PayAnswer>({ ok: false, problem: 'nothingDue' });
    }

    return data<PayAnswer>({ ok: false, problem: problemOf(error, 'pay', visit.site.id) });
  }
};
