import { ORPCError } from '@orpc/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { payments } from '#/db/schema/bookings.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/logger.ts';
import { queueClosing } from './closeJob.ts';
import { syncInvoice } from './payments.ts';

const pendingOf = (tx: Tx, bookingIds: string[]) =>
  tx
    .select({ bookingId: payments.bookingId, invoiceId: payments.invoiceId })
    .from(payments)
    .where(and(inArray(payments.bookingId, bookingIds), eq(payments.status, 'pending')));

/** In the cancelling transaction, after the bookings are marked cancelled. */
export const queueClosingAll = async (tx: Tx, orgId: string, bookingIds: string[]) => {
  const open = new Set((await pendingOf(tx, bookingIds)).map((row) => row.bookingId));

  await inOrder(open, (bookingId) => queueClosing(tx, orgId, bookingId));
};

const isMissing = (error: unknown) => error instanceof ORPCError && error.status === 404;

/** Cancels an open invoice in core; one paid or lapsed meanwhile is recorded as it is. */
const closeInvoice = async (orgId: string, invoiceId: string) => {
  const { payments: corePayments } = core.forOrg(orgId);

  const invoice = await corePayments.cancelInvoice({ id: invoiceId }).catch(async (error) => {
    const known = await corePayments.getInvoice({ id: invoiceId });

    if (known.status === 'pending') throw error;

    return known;
  });

  await syncInvoice(orgId, invoice);
};

const Payload = z.object({ bookingId: z.string().min(1) });

/** The job: every invoice still open for the booking is cancelled in core. */
export const closeInvoices = async (orgId: string, payload: Record<string, unknown>) => {
  const { bookingId } = Payload.parse(payload);
  const open = await withOrg(orgId, (tx) => pendingOf(tx, [bookingId]));

  await inOrder(open, ({ invoiceId }) =>
    closeInvoice(orgId, invoiceId).catch((error: unknown) => {
      if (!isMissing(error)) throw error;

      logger.warn({ orgId, bookingId, invoiceId }, 'core has no such invoice: nothing to close');
    }),
  );

  return open.length;
};
