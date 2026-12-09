import type { CustomerSignIn } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { payments } from '#/db/schema/bookings.ts';
import { INVOICE_REFERENCE } from '#/modules/bookings/payments.ts';
import { Id } from '#/modules/shared.ts';
import { BookingNumber } from './payments.ts';
import { base, mine } from './traveller.ts';

// One of the signed-in traveller's bookings, paid: each payment as core's invoice has it (how and
// when it was paid), and the eBarimt receipts core issued for them. Nothing here is a ledger of
// its own: TMS keeps the payments' amounts, core the invoices and receipts.

const Payment = z.object({
  id: z.string(),
  amount: z.int(),
  paidAmount: z.int(),
  refundedAmount: z.int(),
  status: z.string(),
  createdAt: z.string(),
  /** When core saw it paid; null until then. */
  paidAt: z.string().nullable(),
  /** How it was paid, as core keeps the invoice: `gateway` (online), `transfer`, `cash`… */
  method: z.string(),
  /** The online service, for one paid online (`qpay`). */
  gatewayKind: z.string().nullable(),
});

const Receipt = z.object({
  id: z.string(),
  /** The receipt's number at the tax office (DDTD). */
  billId: z.string().nullable(),
  billDate: z.string().nullable(),
  totalAmount: z.int(),
  /** `put` issues a receipt; `return` cancels one. */
  kind: z.string(),
  status: z.string(),
  /** Still in force: not returned or replaced since. */
  active: z.boolean(),
  createdAt: z.string(),
});

/** The traveller's booking by number, with its payments' rows; another's is a 404. */
const bookingOf = (context: { customer: CustomerSignIn; channelId: string }, number: string) =>
  withOrg(context.customer.orgId, async (tx) => {
    const id = await mine(tx, context, number);

    const rows = await tx
      .select({
        id: payments.id,
        invoiceId: payments.invoiceId,
        amount: payments.amount,
        paidAmount: payments.paidAmount,
        refundedAmount: payments.refundedAmount,
        status: payments.status,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(eq(payments.bookingId, id))
      .orderBy(desc(payments.createdAt));

    return { id, rows };
  });

const paymentList = base
  .route({
    method: 'GET',
    path: '/me/bookings/{number}/payments',
    summary:
      'The payments of one of their bookings, newest first: amount, status, and how and when each was paid',
    tags: ['Payments'],
  })
  .input(z.object({ number: BookingNumber }))
  .output(z.array(Payment))
  .handler(async ({ input, context }) => {
    const { rows } = await bookingOf(context, input.number);
    const invoices = core.forOrg(context.customer.orgId).payments;

    return Promise.all(
      rows.map(async ({ invoiceId, ...row }) => {
        const invoice = await invoices.getInvoice({ id: invoiceId });

        return {
          ...row,
          createdAt: row.createdAt.toISOString(),
          paidAt: invoice.paidAt,
          method: invoice.method,
          gatewayKind: invoice.method === 'gateway' ? invoice.gatewayKind : null,
        };
      }),
    );
  });

/** The booking's receipts as core issued them for TMS. */
const receiptsOf = async (orgId: string, bookingId: string) => {
  const page = await core.forOrg(orgId).ebarimt.receipts({ referenceId: bookingId, limit: 100 });

  return page.data.filter((receipt) => receipt.referenceType === INVOICE_REFERENCE);
};

const receiptList = base
  .route({
    method: 'GET',
    path: '/me/bookings/{number}/receipts',
    summary: "The eBarimt receipts core issued for one of their bookings' payments, newest first",
    tags: ['Payments'],
  })
  .input(z.object({ number: BookingNumber }))
  .output(z.array(Receipt))
  .handler(async ({ input, context }) => {
    const { id } = await bookingOf(context, input.number);

    return (await receiptsOf(context.customer.orgId, id)).map((receipt) => ({
      id: receipt.id,
      billId: receipt.billId,
      billDate: receipt.billDate,
      totalAmount: receipt.totalAmount,
      kind: receipt.kind,
      status: receipt.status,
      active: receipt.inactiveAt === null,
      createdAt: receipt.createdAt,
    }));
  });

const print = base
  .route({
    method: 'GET',
    path: '/me/bookings/{number}/receipts/{id}',
    summary:
      "One of their booking's receipts as a whole HTML page, in the company's print template; only one still in force prints",
    tags: ['Payments'],
  })
  .input(z.object({ number: BookingNumber, id: Id }))
  .output(z.object({ paperSize: z.enum(['58mm', '80mm', 'a4']), html: z.string() }))
  .handler(async ({ input, context }) => {
    const { id } = await bookingOf(context, input.number);

    const theirs = (await receiptsOf(context.customer.orgId, id)).some(
      (receipt) => receipt.id === input.id,
    );

    // Another booking's receipt, or another company's, is no receipt of theirs.
    if (!theirs) throw new ORPCError('NOT_FOUND', { message: 'No such receipt' });

    return core
      .forOrg(context.customer.orgId)
      .ebarimt.printReceipt({ id: input.id })
      .catch((error: unknown) => {
        if (error instanceof ORPCError && error.code === 'RECEIPT_NOT_PRINTABLE') {
          throw new ORPCError('CONFLICT', { message: 'Only a receipt still in force prints' });
        }

        throw error;
      });
  });

export const meReceiptRoutes = { paymentList, receipts: receiptList, receipt: print };
