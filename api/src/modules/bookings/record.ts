import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { payments } from '#/db/schema/bookings.ts';
import { callsCore } from '#/orpc.ts';
import { invoiceRouting } from '../settings/payments.ts';
import { conflict, found, Id, Money, Short } from '../shared.ts';
import { whilePaying } from './claim.ts';
import { switchTo } from './close.ts';
import { linesOf } from './invoiceLines.ts';
import { dueOf, INVOICE_REFERENCE, loadToPay, syncInvoiceIn } from './payments.ts';

// Erxes moves no money for a bank transfer: the traveller sends it to the seller's account
// (Settings › Payments › Bank transfer), and a member records it here once it arrives. Core keeps
// it as a paid invoice, so the booking's totals, its receipt and `tms.booking.paid` follow as for
// any other payment.

/** A bank transfer that reached the seller's account, recorded by hand as a paid core invoice. */
export const recordPayment = callsCore(PERMISSIONS.paymentRecord)
  .route({
    summary:
      'Record a bank transfer that reached the seller as a paid core invoice (minor units, up to what is due); writes audit',
  })
  .input(
    z.object({
      bookingId: Id,
      amount: Money.min(1),
      /** What the member saw: the sender, the bank's reference. */
      note: Short.default(''),
    }),
  )
  .output(createSelectSchema(payments).omit({ orgId: true }))
  .handler(async ({ input, context: { member } }) =>
    whilePaying(member.orgId, input.bookingId, async () => {
      // The transfer pays what an open online invoice asked for: that invoice is cancelled in core
      // first, so nobody pays it as well. One paid meanwhile is counted, and then less is due.
      await switchTo(member.orgId, input.bookingId, null);

      const { booking, tour } = await withOrg(member.orgId, (tx) => loadToPay(tx, input.bookingId));
      const due = dueOf(booking);

      if (input.amount > due) {
        throw conflict('Up to {{due}} is left to pay', {
          due: Math.max(due, 0),
          currency: booking.currency,
        });
      }

      const { ebarimtId } = await invoiceRouting(member.orgId, booking.channelId, undefined);

      const invoice = await core.forOrg(member.orgId).payments.recordPayment({
        method: 'transfer',
        amount: input.amount,
        currency: booking.currency,
        description: `Tour booking ${booking.number}`,
        referenceType: INVOICE_REFERENCE,
        referenceId: booking.id,
        metadata: { bookingId: booking.id, number: booking.number, note: input.note },
        lines: linesOf(tour, booking, input.amount),
        ebarimtId,
        dedupeKey: `${booking.id}:${booking.paidAmount}:${booking.refundedAmount}:transfer:${input.amount}`,
      });

      return withOrg(member.orgId, async (tx) => {
        await tx
          .insert(payments)
          .values({
            orgId: member.orgId,
            bookingId: booking.id,
            invoiceId: invoice.id,
            amount: invoice.amount,
            createdBy: member.userId,
          })
          .onConflictDoNothing();

        const saved = await syncInvoiceIn(tx, member.orgId, invoice, member.userId);

        await recordAudit(tx, {
          orgId: member.orgId,
          userId: member.userId,
          action: 'tms.booking.payment_recorded',
          targetType: 'booking',
          targetId: booking.id,
          targetLabel: booking.number,
          changes: {
            amount: input.amount,
            currency: booking.currency,
            method: 'transfer',
            note: input.note,
            invoiceId: invoice.id,
          },
        });

        return found(saved, 'The payment was not saved');
      });
    }),
  );
