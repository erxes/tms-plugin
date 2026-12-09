import { logger } from '../../server/logger.ts';
import type { SiteRequest } from '../context.ts';
import { moneyOf, momentOf } from '../format.ts';
import type { Language } from '../languages.ts';

// The rest of a signed-in traveller's booking page: how it was paid, the receipts core issued,
// and where a request to cancel it stands. All as TMS and core answer; nothing is added up here.

type Me = ReturnType<SiteRequest['guest']>['me']['bookings'];

const METHODS: Record<string, 'online' | 'transfer' | 'cash'> = {
  gateway: 'online',
  transfer: 'transfer',
  cash: 'cash',
};

/** Each payment, newest first: how much, how, and when core saw it paid. */
const historyOf = async (
  me: Me,
  number: string,
  currency: string,
  language: Language,
  timeZone: string,
) =>
  (await me.paymentList({ number })).map((payment) => ({
    id: payment.id,
    amount: moneyOf(payment.paidAmount || payment.amount, currency, language),
    refunded:
      payment.refundedAmount > 0 ? moneyOf(payment.refundedAmount, currency, language) : null,
    status: payment.status,
    method: METHODS[payment.method] ?? ('other' as const),
    when: momentOf(payment.paidAt ?? payment.createdAt, language, timeZone),
  }));

/**
 * The receipts core issued; none when the company issues no eBarimt receipts. The date is when
 * core issued it, as the payments show theirs; the tax office's own date prints on the receipt.
 */
const receiptsOf = async (
  visit: SiteRequest,
  number: string,
  currency: string,
  language: Language,
  timeZone: string,
) => {
  try {
    return (await visit.guest(null).me.bookings.receipts({ number })).map((receipt) => ({
      id: receipt.id,
      billId: receipt.billId,
      when: momentOf(receipt.createdAt, language, timeZone),
      amount: moneyOf(receipt.totalAmount, currency, language),
      returned: receipt.kind === 'return' || !receipt.active,
      printable: receipt.kind === 'put' && receipt.active && receipt.status === 'success',
    }));
  } catch (error) {
    logger.warn({ err: error, site: visit.site.id }, 'no receipts from TMS');

    return null;
  }
};

/** Where cancelling stands: whether it may be asked, the policy's estimate, and the request. */
const cancellationOf = async (me: Me, number: string, language: Language, timeZone: string) => {
  const state = await me.cancellation({ number });
  const money = (amount: number) => moneyOf(amount, state.currency, language);

  return {
    requestable: state.requestable,
    estimate: state.estimate && {
      percent: state.estimate.percent,
      amount: money(state.estimate.amount),
    },
    request: state.request && {
      status: state.request.status,
      reason: state.request.reason,
      note: state.request.decisionNote,
      asked: momentOf(state.request.createdAt, language, timeZone),
    },
  };
};

export const bookingParts = async (
  visit: SiteRequest,
  number: string,
  currency: string,
  language: Language,
) => {
  const me = visit.guest(null).me.bookings;
  const { timezone } = await visit.tms.site();

  const [history, receipts, cancellation] = await Promise.all([
    historyOf(me, number, currency, language, timezone),
    receiptsOf(visit, number, currency, language, timezone),
    cancellationOf(me, number, language, timezone),
  ]);

  return { history, receipts, cancellation };
};

export type BookingParts = Awaited<ReturnType<typeof bookingParts>>;
