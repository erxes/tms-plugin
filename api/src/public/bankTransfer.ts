import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { whilePaying } from '#/modules/bookings/claim.ts';
import { loadToPay } from '#/modules/bookings/payments.ts';
import { bankTransferFor, BankTransferOption } from '#/modules/settings/bankTransfer.ts';
import { conflict, Id, refuse } from '#/modules/shared.ts';
import { reachBooking } from './access.ts';
import { callsCore, fetches } from './orpc.ts';
import { switchTo } from '#/modules/bookings/close.ts';
import { Part, partDue } from './payments.ts';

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

/** What a bank transfer answers: the account, the amount and the reference for the note. */
export const TransferDetails = BankTransferOption.extend({
  bookingId: z.string(),
  /** The booking number, to write in the transfer note. */
  reference: z.string(),
  amount: z.int(),
  currency: z.string(),
});

/**
 * The traveller pays the deposit or the rest by bank transfer: the booking stays unpaid until staff
 * record the payment, and its open online invoices are cancelled so it is never paid twice.
 * `reach` checks first that the caller may pay this booking.
 */
export const transferPart = (
  member: PluginMember,
  channelId: string,
  bookingId: string,
  part: z.infer<typeof Part>,
  reach: (tx: Tx) => Promise<unknown>,
) =>
  whilePaying(member.orgId, bookingId, async () => {
    const option = await withOrg(member.orgId, async (tx) => {
      await reach(tx);
      // A cancelled booking takes no money.
      await loadToPay(tx, bookingId);

      return bankTransferFor(tx, channelId);
    });

    if (!option) throw refuse('BAD_REQUEST', NOT_OFFERED);

    await switchTo(member.orgId, bookingId, null);

    const toPay = await withOrg(member.orgId, (tx) => loadToPay(tx, bookingId));
    const { booking } = toPay;
    const { due, wanted } = partDue(toPay, part);

    if (wanted < 1) {
      throw conflict(part === 'deposit' ? 'The deposit is paid' : 'Nothing is left to pay', {
        due: Math.max(due, 0),
      });
    }

    return {
      ...option,
      bookingId: booking.id,
      reference: booking.number,
      amount: wanted,
      currency: booking.currency,
    };
  });

const transfer = callsCore('bookings:write')
  .route({
    method: 'POST',
    path: '/bookings/{id}/bank-transfer',
    summary:
      'Pay what is left, or the deposit, by bank transfer: the account, the amount and the reference to write in the transfer note',
    tags: ['Payments'],
  })
  .input(z.object({ id: Id, part: Part }))
  .output(TransferDetails)
  .handler(({ input, context }) =>
    transferPart(context.member, context.channelId, input.id, input.part, (tx) =>
      reachBooking(tx, context, input.id, 'pay'),
    ),
  );

export const bankTransferRoutes = {
  bookings: { bankTransfer: transfer },
  payments: { bankTransfer: account },
};
