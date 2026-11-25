import { EbarimtReceipt } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { bookings, payments } from '#/db/schema/bookings.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import { conflict, found, Id, refuse } from '../shared.ts';
import { BuyerFields, checkBuyer, taxBuyerOf } from './buyer.ts';
import { INVOICE_REFERENCE } from './payments.ts';

// Core issues eBarimt tax receipts for paid invoices, when the organisation
// has turned eBarimt on for TMS. TMS says who a receipt is for and shows
// what core issued; it computes no taxes.

const Receipt = EbarimtReceipt.omit({
  source: true,
  referenceType: true,
  referenceId: true,
  inactiveAt: true,
  createdAt: true,
  updatedAt: true,
}).extend({ inactiveAt: z.iso.datetime().nullable(), createdAt: z.iso.datetime() });

const CoreError = z.object({
  code: z.enum([
    'COMPANY_NOT_FOUND',
    'TAX_OFFICE_UNAVAILABLE',
    'EBARIMT_NOT_SET_UP',
    'RECEIPT_NOT_PRINTABLE',
  ]),
});

/** Core's eBarimt errors, in words a member can act on. */
const MESSAGES: Record<z.infer<typeof CoreError>['code'], [Parameters<typeof refuse>[0], string]> =
  {
    COMPANY_NOT_FOUND: ['NOT_FOUND', 'The tax office has no company with this number'],
    TAX_OFFICE_UNAVAILABLE: [
      'SERVICE_UNAVAILABLE',
      'The tax office is not answering; try again soon',
    ],
    EBARIMT_NOT_SET_UP: ['CONFLICT', 'eBarimt is not set up in erxes settings'],
    RECEIPT_NOT_PRINTABLE: ['CONFLICT', 'Only an issued receipt that is still in force prints'],
  };

const explained = (error: unknown): never => {
  const parsed = error instanceof ORPCError ? CoreError.safeParse(error) : undefined;

  if (!parsed?.success) throw error;

  const [code, message] = MESSAGES[parsed.data.code];

  throw refuse(code, message, {}, { cause: error });
};

/** As `explained`, for a call naming a receipt: core answers 404 for one that isn't TMS's. */
const explainedReceipt = (error: unknown): never => {
  if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
    throw refuse('NOT_FOUND', 'No such receipt', {}, { cause: error });
  }

  return explained(error);
};

/** The booking's tax receipts, newest first: issued, returned and replaced ones. */
const list = readsCore(PERMISSIONS.bookingView)
  .route({
    summary: "List a booking's eBarimt tax receipts from core: issued, returned and replaced ones",
  })
  .input(z.object({ bookingId: Id }))
  .output(z.array(Receipt))
  .handler(async ({ input, context: { member } }) => {
    await withOrg(member.orgId, async (tx) =>
      found(
        (
          await tx
            .select({ id: bookings.id })
            .from(bookings)
            .where(eq(bookings.id, input.bookingId))
        )[0],
        'No such booking',
      ),
    );

    const page = await core
      .forOrg(member.orgId)
      .ebarimt.receipts({ referenceId: input.bookingId, limit: 100 });

    return page.data.filter((receipt) => receipt.referenceType === INVOICE_REFERENCE);
  });

const { orgId, ...paymentColumns } = getTableColumns(payments);

/**
 * Changes who a paid payment's receipt is for; core replaces an issued one.
 * `taxReceipt: false` returns an issued receipt; `true` issues one again.
 */
const setBuyer = callsCore(PERMISSIONS.paymentManage)
  .route({
    summary:
      "Change who a paid payment's eBarimt receipt is for; core replaces an issued one, or returns it with taxReceipt false",
  })
  .input(checkBuyer(z.object({ paymentId: Id, ...BuyerFields.shape })))
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { member } }) => {
    const payment = await withOrg(member.orgId, async (tx) =>
      found(
        (await tx.select(paymentColumns).from(payments).where(eq(payments.id, input.paymentId)))[0],
        'No such payment',
      ),
    );

    if (payment.status !== 'paid') throw conflict('Only a paid payment has a receipt');

    return core
      .forOrg(member.orgId)
      .ebarimt.setBuyer({
        invoiceId: payment.invoiceId,
        taxBuyer: input.taxReceipt === false ? undefined : (taxBuyerOf(input) ?? {}),
        taxReceipt: input.taxReceipt,
      })
      .catch(explained);
  });

/** An issued receipt as a whole HTML page, in the organisation's print template for TMS. */
const print = readsCore(PERMISSIONS.bookingView)
  .route({
    summary:
      "Render an issued eBarimt receipt as a full HTML page in the org's TMS print template, with its paper size",
  })
  .input(z.object({ id: Id }))
  .output(z.object({ paperSize: z.enum(['58mm', '80mm', 'a4']), html: z.string() }))
  .handler(async ({ input, context: { member } }) =>
    core.forOrg(member.orgId).ebarimt.printReceipt({ id: input.id }).catch(explainedReceipt),
  );

/** Emails an issued receipt, in the same template, and audits who sent it where. */
const email = callsCore(PERMISSIONS.paymentManage)
  .route({
    summary: 'Email an issued eBarimt receipt to an address through core and write an audit entry',
  })
  .input(z.object({ id: Id, to: z.email() }))
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ input, context: { member } }) => {
    const sent = await core
      .forOrg(member.orgId)
      .ebarimt.emailReceipt({ id: input.id, to: input.to })
      .catch(explainedReceipt);

    await withOrg(member.orgId, async (tx) =>
      recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.receipt.emailed',
        targetType: 'receipt',
        targetId: input.id,
        changes: { to: input.to },
      }),
    );

    return sent;
  });

export const receiptProcedures = { list, setBuyer, print, email };
