import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { whilePaying } from '#/modules/bookings/claim.ts';
import { loadToPay } from '#/modules/bookings/payments.ts';
import { bankTransferFor, BankTransferOption } from '#/modules/settings/bankTransfer.ts';
import { conflict, Id, refuse } from '#/modules/shared.ts';
import { ownBooking } from './bookings.ts';
import { callsCore, fetches } from './orpc.ts';
import { Part, partDue, switchTo } from './payments.ts';

const NOT_OFFERED = 'This channel takes no bank transfers';

const account = fetches('bookings:write')
  .route({
    method: 'GET',
    path: '/payments/bank-transfer',
    summary:
      "The bank account this channel's travellers may transfer to, when it offers bank transfer; staff confirm the payment by hand",
    tags: ['Payments'],
  })
  .output(
    z.discriminatedUnion('offered', [
      z.object({ offered: z.literal(false) }),
      BankTransferOption.extend({ offered: z.literal(true) }),
    ]),
  )
  .handler(async ({ context: { tx, channelId } }) => {
    const option = await bankTransferFor(tx, channelId);

    return option ? { offered: true as const, ...option } : { offered: false as const };
  });

/**
 * The traveller pays the deposit or the rest by bank transfer: the booking stays unpaid until staff
 * record the payment, and its open online invoices are cancelled so it is never paid twice.
 */
const transfer = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/bank-transfer',
    summary:
      'Pay what is left, or the deposit, by bank transfer: the account, the amount and the reference to write in the transfer note',
    tags: ['Payments'],
  })
  .input(z.object({ id: Id, part: Part }))
  .output(
    BankTransferOption.extend({
      bookingId: z.string(),
      /** The booking number, to write in the transfer note. */
      reference: z.string(),
      amount: z.int(),
      currency: z.string(),
    }),
  )
  .handler(async ({ input, context: { member, channelId } }) =>
    whilePaying(member.orgId, input.id, async () => {
      const option = await withOrg(member.orgId, async (tx) => {
        await ownBooking(tx, channelId, input.id);
        // A cancelled booking takes no money.
        await loadToPay(tx, input.id);

        return bankTransferFor(tx, channelId);
      });

      if (!option) throw refuse('BAD_REQUEST', NOT_OFFERED);

      await switchTo(member.orgId, input.id, null);

      const toPay = await withOrg(member.orgId, (tx) => loadToPay(tx, input.id));
      const { booking } = toPay;
      const { due, wanted } = partDue(toPay, input.part);

      if (wanted < 1) {
        throw conflict(
          input.part === 'deposit' ? 'The deposit is paid' : 'Nothing is left to pay',
          {
            due: Math.max(due, 0),
          },
        );
      }

      return {
        ...option,
        bookingId: booking.id,
        reference: booking.number,
        amount: wanted,
        currency: booking.currency,
      };
    }),
  );

export const bankTransferRoutes = {
  bookings: { bankTransfer: transfer },
  payments: { bankTransfer: account },
};
