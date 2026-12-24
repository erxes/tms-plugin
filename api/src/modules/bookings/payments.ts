import type { Invoice } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, count, desc, eq, inArray, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { bookings, payments } from '#/db/schema/bookings.ts';
import { tours } from '#/db/schema/catalog.ts';
import { inOrder } from '#/lib/sequence.ts';
import { callsCore } from '#/orpc.ts';
import { invoiceRouting } from '../settings/payments.ts';
import { conflict, digitsOf, found, Id, Money } from '../shared.ts';
import { BuyerFields, checkBuyer, taxBuyerOf } from './buyer.ts';
import { whilePaying } from './claim.ts';
import { linesOf } from './invoiceLines.ts';
import { inInvoiceCurrency, invoiceInPayable, toBooking } from './invoiceFx.ts';
import { queueClosing } from './closeJob.ts';
import { type BookingRow, lockBooking, Payment, paymentColumns } from './model.ts';
import { soldAs } from './soldAs.ts';
import { say } from '#/sentences.ts';
import { dueAtBooking } from './schedule.ts';

// Core owns the money: invoices, gateways and refunds. TMS keeps which
// invoice is for which booking, and the booking's paid and refunded totals,
// which core's payment events keep current.

/** The invoices' reference type, so payment events can be told apart from other plugins'. */
export const INVOICE_REFERENCE = 'tms_booking';

export const PaymentRequest = Payment.extend({
  qrImage: z.string().nullable(),
  shortUrl: z.string().nullable(),
  links: z.array(z.object({ name: z.string(), logo: z.string().nullable(), link: z.string() })),
  expiresAt: z.string(),
});

export const loadToPay = async (tx: Tx, bookingId: string) => {
  const booking = await lockBooking(tx, bookingId);

  if (booking.status === 'cancelled') throw conflict('This booking is cancelled');

  // The invoice names the tour as the booking was sold; invoices already made keep theirs.
  const [tour] = await tx
    .select({ name: soldAs.name, productId: tours.productId })
    .from(bookings)
    .innerJoin(tours, eq(tours.id, bookings.tourId))
    .leftJoin(soldAs.revisions, soldAs.match)
    .where(eq(bookings.id, booking.id));

  return { booking, tour, deposit: await dueAtBooking(tx, booking) };
};

/** `55,500 MNT`: an amount in minor units, as a summary's data. */
const amountOf = (minor: number, currency: string) =>
  `${new Intl.NumberFormat('en', { maximumFractionDigits: digitsOf(currency) }).format(minor / 10 ** digitsOf(currency))} ${currency}`;

/** Says on the booking's timeline that money came in or went back, and how much. */
const publishMoney = (
  tx: Tx,
  orgId: string,
  booking: BookingRow,
  { paid, refunded, actorUserId }: { paid: number; refunded: number; actorUserId: string | null },
) => {
  const { id, number, currency } = booking;

  const moved = [
    ['tms.booking.payment_received', 'paymentReceived', paid - booking.paidAmount],
    ['tms.booking.refunded', 'bookingRefunded', refunded - booking.refundedAmount],
  ] as const;

  return inOrder(
    moved.filter(([, , amount]) => amount > 0),
    ([type, sentence, amount]) =>
      publishEvent(tx, {
        orgId,
        type,
        entityType: 'booking',
        entityId: id,
        customerId: booking.customerId,
        payload: { bookingId: id, number, amount, paid, refunded, currency },
        summary: say(sentence, { amount: amountOf(amount, currency), number }),
        actorUserId,
        dedupeKey: `${type}:${id}:${paid}:${refunded}`,
      }),
  );
};

/**
 * Sets the booking's totals from its invoices; publishes what came in or went back, and
 * `tms.booking.paid` when it becomes paid in full.
 */
const totalUp = async (tx: Tx, orgOf: string, bookingId: string, actorUserId: string | null) => {
  const booking = await lockBooking(tx, bookingId);

  const [sums] = await tx
    .select({
      paid: sum(payments.paidAmount).mapWith(Number),
      refunded: sum(payments.refundedAmount).mapWith(Number),
    })
    .from(payments)
    .where(eq(payments.bookingId, bookingId));

  const paid = sums?.paid ?? 0;
  const refunded = sums?.refunded ?? 0;

  if (paid !== booking.paidAmount || refunded !== booking.refundedAmount) {
    await tx
      .update(bookings)
      .set({ paidAmount: paid, refundedAmount: refunded })
      .where(eq(bookings.id, bookingId));
    await publishMoney(tx, orgOf, booking, { paid, refunded, actorUserId });
  }

  if (paid >= booking.totalAmount && booking.paidAmount < booking.totalAmount) {
    await publishEvent(tx, {
      orgId: orgOf,
      type: 'tms.booking.paid',
      entityType: 'booking',
      entityId: booking.id,
      customerId: booking.customerId,
      payload: { bookingId: booking.id, number: booking.number, paid, currency: booking.currency },
      summary: say('bookingPaid', { number: booking.number }),
      actorUserId,
      dedupeKey: `booking-paid:${booking.id}`,
    });
  }
};

/** Brings the stored payment in line with core's invoice, in the booking's currency. */
export const syncInvoiceIn = async (
  tx: Tx,
  orgOf: string,
  invoice: Invoice,
  actorUserId: string | null,
) => {
  const [stored] = await tx
    .select(paymentColumns)
    .from(payments)
    .where(eq(payments.invoiceId, invoice.id));

  const inBooking = (x: number) =>
    stored && inInvoiceCurrency(stored, invoice) ? toBooking(stored, x) : x;

  const paid = invoice.status === 'paid' || invoice.status === 'refunded';

  const [payment] = await tx
    .update(payments)
    .set({
      status: invoice.status,
      paidAmount: paid ? inBooking(invoice.paidAmount ?? 0) : 0,
      refundedAmount: sql`greatest(${payments.refundedAmount}, ${inBooking(invoice.refundedAmount)})`,
    })
    .where(
      and(
        eq(payments.invoiceId, invoice.id),
        invoice.status === 'pending' ? eq(payments.status, 'pending') : undefined,
      ),
    )
    .returning(paymentColumns);

  if (payment) await totalUp(tx, orgOf, payment.bookingId, actorUserId);

  return payment;
};

export const syncInvoice = async (
  orgOf: string,
  invoice: Invoice,
  actorUserId: string | null = null,
) => withOrg(orgOf, (tx) => syncInvoiceIn(tx, orgOf, invoice, actorUserId));

type ToPay = Awaited<ReturnType<typeof loadToPay>>;

export const dueOf = (booking: ToPay['booking']) =>
  booking.totalAmount - booking.paidAmount + booking.refundedAmount;

type InvoiceExtras = Pick<
  Parameters<ReturnType<typeof core.forOrg>['payments']['createInvoice']>[0],
  'expiresInMinutes' | 'taxBuyer' | 'taxReceipt' | 'gatewayId' | 'ebarimtId' | 'returnUrl'
> & { dedupeKey: string };

const ENDED = ['expired', 'cancelled', 'failed'] as const;

/**
 * The invoice's `dedupeKey`: the same while the booking's payments stand as they did, so a double
 * press or a retry gets the invoice core made the first time; `open` invoices, an ended one or a
 * payment make the next ask a new invoice.
 */
export const attemptKey = async (
  orgOf: string,
  booking: ToPay['booking'],
  open: number,
  amount: number,
) => {
  const [ended] = await withOrg(orgOf, (tx) =>
    tx
      .select({ n: count() })
      .from(payments)
      .where(and(eq(payments.bookingId, booking.id), inArray(payments.status, [...ENDED]))),
  );

  return `${booking.id}:${booking.paidAmount}:${booking.refundedAmount}:${ended?.n ?? 0}:${open}:${amount}`;
};

export const invoiceFor = async (
  member: Pick<PluginMember, 'orgId' | 'userId'>,
  booking: ToPay['booking'],
  tour: ToPay['tour'],
  amount: number,
  extras: InvoiceExtras,
): Promise<z.infer<typeof PaymentRequest>> => {
  const { invoice, fx } = await invoiceInPayable(member.orgId, booking.currency, amount, (ask) =>
    core.forOrg(member.orgId).payments.createInvoice({
      amount: ask.amount,
      currency: ask.currency,
      description: `Tour booking ${booking.number}${ask.note}`,
      referenceType: INVOICE_REFERENCE,
      referenceId: booking.id,
      metadata: { bookingId: booking.id, number: booking.number, ...ask.original },
      lines: linesOf(tour, booking, ask.amount),
      ...extras,
    }),
  );

  const { saved, cancelled } = await withOrg(member.orgId, async (tx) => {
    const { status } = await lockBooking(tx, booking.id);

    await tx
      .insert(payments)
      .values({
        orgId: member.orgId,
        bookingId: booking.id,
        invoiceId: invoice.id,
        amount: fx ? amount : invoice.amount,
        createdBy: member.userId,
        ...fx,
      })
      .onConflictDoNothing();

    const [row] = await tx
      .select(paymentColumns)
      .from(payments)
      .where(eq(payments.invoiceId, invoice.id));

    if (status === 'cancelled') {
      await queueClosing(tx, member.orgId, booking.id, `${booking.id}:${invoice.id}`);
    }

    return {
      saved: found(row, 'The payment was not saved'),
      cancelled: status === 'cancelled',
    };
  });

  if (cancelled) throw conflict('This booking is cancelled');

  if (invoice.status !== 'pending') {
    await syncInvoice(member.orgId, invoice);

    throw conflict('That invoice is no longer open: ask again', {}, { status: invoice.status });
  }

  return shownWith(saved, invoice);
};

export const shownWith = <T>(payment: T, invoice: Pick<Invoice, 'payment' | 'expiresAt'>) => ({
  ...payment,
  qrImage: invoice.payment.qrImage,
  shortUrl: invoice.payment.shortUrl,
  links: invoice.payment.links,
  expiresAt: invoice.expiresAt,
});

export const pendingOf = async (orgOf: string, bookingId: string) => {
  const rows = await withOrg(orgOf, (tx) =>
    tx
      .select(paymentColumns)
      .from(payments)
      .where(and(eq(payments.bookingId, bookingId), eq(payments.status, 'pending')))
      .orderBy(desc(payments.createdAt)),
  );

  const invoices = await Promise.all(
    rows.map(async (row) => core.forOrg(orgOf).payments.getInvoice({ id: row.invoiceId })),
  );

  await Promise.all(invoices.map(async (invoice) => syncInvoice(orgOf, invoice)));

  return rows.flatMap((row, at) => {
    const invoice = invoices[at];

    return invoice?.status === 'pending' ? [{ payment: row, invoice }] : [];
  });
};

/** An invoice through core for what is left to pay, or for `amount`; its tax receipt is for the company or person named, a person by default, or none with `taxReceipt: false`. */
const request = callsCore(PERMISSIONS.paymentManage)
  .route({
    summary:
      'Open a core invoice for what is left to pay or `amount` (minor units), with QR and payment links and its tax receipt buyer',
  })
  .input(
    checkBuyer(
      z.object({
        bookingId: Id,
        amount: Money.min(1).optional(),
        expiresInMinutes: z
          .int()
          .min(1)
          .max(60 * 24 * 7)
          .optional(),
        /** One of the booking's payment accounts (`payments.gateways`); else its seller's first. */
        gatewayId: Id.optional(),
        ...BuyerFields.shape,
      }),
    ),
  )
  .output(PaymentRequest)
  .handler(async ({ input, context: { member } }) =>
    whilePaying(member.orgId, input.bookingId, async () => {
      const open = await pendingOf(member.orgId, input.bookingId);
      const { booking, tour } = await withOrg(member.orgId, (tx) => loadToPay(tx, input.bookingId));
      const routing = await invoiceRouting(member.orgId, booking.channelId, input.gatewayId);
      const due = dueOf(booking) - open.reduce((total, { payment }) => total + payment.amount, 0);
      const amount = input.amount ?? due;

      if (amount < 1 || amount > due) {
        throw conflict('Up to {{due}} is left to pay, after the open invoices', {
          due: Math.max(due, 0),
          currency: booking.currency,
        });
      }

      const buyer = input.taxReceipt === false ? 'none' : (input.companyNo ?? input.consumerNo);

      return invoiceFor(member, booking, tour, amount, {
        expiresInMinutes: input.expiresInMinutes,
        taxBuyer: taxBuyerOf(input),
        taxReceipt: input.taxReceipt,
        ...routing,
        dedupeKey: `${await attemptKey(member.orgId, booking, open.length, amount)}:${buyer ?? 'person'}:${routing.gatewayId ?? 'default'}`,
      });
    }),
  );

/** Asks core for the invoice again, for a payment the event stream hasn't reached yet. */
const refresh = callsCore(PERMISSIONS.bookingView)
  .route({
    summary:
      "Fetch a payment's invoice from core again and sync its status and the booking's paid and refunded totals",
  })
  .input(z.object({ paymentId: Id }))
  .output(Payment)
  .handler(async ({ input, context: { member } }) => {
    const payment = await withOrg(member.orgId, async (tx) =>
      found(
        (await tx.select(paymentColumns).from(payments).where(eq(payments.id, input.paymentId)))[0],
        'No such payment',
      ),
    );

    const invoice = await core.forOrg(member.orgId).payments.getInvoice({ id: payment.invoiceId });

    return found(await syncInvoice(member.orgId, invoice, member.userId), 'No such payment');
  });

export const paymentProcedures = { request, refresh };
