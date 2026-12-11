import type { Invoice } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { payments, bookings } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { conflict, found, Id } from '../shared.ts';
import { inBookingCurrency, inInvoiceCurrency } from './invoiceFx.ts';
import { bookingColumns } from './model.ts';
import { INVOICE_REFERENCE } from './payments.ts';
import type { RefundAttempt } from './refundAttempts.ts';
import { refundAuthorized } from './refunds.ts';

const { orgId, ...paymentColumns } = getTableColumns(payments);

export const RefundSelection = z.object({ paymentId: Id, bookingId: Id.optional() });

type PaymentSelection = z.infer<typeof RefundSelection>;

export const loadPayment = async (tx: Tx, input: PaymentSelection) => {
  const [payment] = await tx
    .select(paymentColumns)
    .from(payments)
    .where(eq(payments.id, input.paymentId));

  return found(
    payment && (!input.bookingId || input.bookingId === payment.bookingId) ? payment : undefined,
    'No such payment',
  );
};

export type SelectedPayment = Awaited<ReturnType<typeof loadPayment>>;

/**
 * The payment's invoice, checked against it. Given the booking's `currency`, an invoice made in
 * another currency comes back with its amounts in the booking's.
 */
export const checkedInvoice = (invoice: Invoice, payment: SelectedPayment, currency?: string) => {
  const converted = inInvoiceCurrency(payment, invoice);

  if (
    invoice.id !== payment.invoiceId ||
    invoice.referenceType !== INVOICE_REFERENCE ||
    invoice.referenceId !== payment.bookingId ||
    (currency !== undefined && !converted && invoice.currency !== currency)
  ) {
    throw conflict('This invoice does not match the booking and currency.');
  }

  return currency === undefined ? invoice : inBookingCurrency(invoice, payment, currency);
};

const balancesOf = async (tx: Tx, bookingId: string) => {
  const [row] = await tx
    .select({ booking: bookingColumns, startDate: departures.startDate })
    .from(bookings)
    .innerJoin(departures, eq(departures.id, bookings.departureId))
    .where(eq(bookings.id, bookingId));

  return {
    ...found(row, 'No such booking'),
    payments: await tx
      .select(paymentColumns)
      .from(payments)
      .where(eq(payments.bookingId, bookingId)),
  };
};

export const loadBalances = async (member: PluginMember, payment: SelectedPayment) => {
  const {
    booking,
    startDate,
    payments: linked,
  } = await withOrg(member.orgId, (tx) => balancesOf(tx, payment.bookingId));

  const client = core.forOrg(member.orgId).payments;

  const invoices = await Promise.all(
    linked.map(async (row) =>
      checkedInvoice(await client.getInvoice({ id: row.invoiceId }), row, booking.currency),
    ),
  );

  const invoice = found(
    invoices.find((row) => row.id === payment.invoiceId),
    'No such payment',
  );

  const totalPaid = invoices.reduce(
    (total, row) =>
      total + (row.status === 'paid' || row.status === 'refunded' ? (row.paidAmount ?? 0) : 0),
    0,
  );

  const totalRefunded = invoices.reduce(
    (total, row, index) => total + Math.max(row.refundedAmount, linked[index]?.refundedAmount ?? 0),
    0,
  );

  if (!Number.isSafeInteger(totalPaid) || !Number.isSafeInteger(totalRefunded)) {
    throw conflict('The booking payment totals exceed the supported amount.');
  }

  const stale = invoices.filter((row, index) => {
    const local = linked[index];

    return (
      local &&
      (row.status !== local.status ||
        row.refundedAmount > local.refundedAmount ||
        ((row.status === 'paid' || row.status === 'refunded') &&
          row.paidAmount !== local.paidAmount))
    );
  });

  return { booking, startDate, invoice, totalPaid, totalRefunded, stale };
};

// These Core adapters require a completed cancellation or refund response. PayPal and
// WeChat Pay can return a refund ID while settlement is pending, which Core cannot represent.
const finalRefundGateways = new Set(['hipay', 'storepay', 'test']);

export const quoteOf = (
  {
    booking,
    startDate,
    invoice,
    totalPaid,
    totalRefunded,
  }: Awaited<ReturnType<typeof loadBalances>>,
  activeAttempt?: RefundAttempt,
) => {
  const cancelled = booking.status === 'cancelled';
  const refunded = Math.max(totalRefunded, booking.refundedAmount);

  const authorized = cancelled
    ? refundAuthorized({ ...booking, paidAmount: totalPaid }, startDate)
    : null;

  const remaining = authorized === null ? null : Math.max(authorized - refunded, 0);
  const refundable = invoice.status === 'paid' ? invoice.refundable.amount : 0;

  const requiresExternalSettlement =
    invoice.refundable.gateway !== 'none' && !finalRefundGateways.has(invoice.gatewayKind ?? '');

  return {
    currency: booking.currency,
    totalPaid,
    authorized,
    refunded,
    remaining,
    paymentRefundable: refundable,
    maximum: Math.min(remaining ?? refundable, refundable),
    gateway: requiresExternalSettlement ? ('none' as const) : invoice.refundable.gateway,
    requiresExternalSettlement,
    activeStatus: activeAttempt?.status ?? null,
  };
};
