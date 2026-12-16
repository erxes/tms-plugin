import { randomUUID } from 'node:crypto';
import type {
  EbarimtReceipt,
  Invoice,
  InvoiceLineInput,
  PaymentGateway,
  Refund,
  TaxBuyer,
} from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { ebarimtConfigsOf, ebarimtState, putReceipt } from './fake-ebarimt.ts';
import { refuses } from './fake-rates.ts';
import { now } from './fake-rows.ts';

const invoicesByOrg = new Map<string, Invoice[]>();

export const coreInvoices = (orgId: string) => {
  let invoices = invoicesByOrg.get(orgId);

  if (!invoices) {
    invoices = [];
    invoicesByOrg.set(orgId, invoices);
  }

  return invoices;
};

const gatewaysByOrg = new Map<string, PaymentGateway[]>();

const gatewaysOf = (orgId: string) => {
  let gateways = gatewaysByOrg.get(orgId);

  if (!gateways) {
    gateways = [];
    gatewaysByOrg.set(orgId, gateways);
  }

  return gateways;
};

/** A gateway connected on core's Settings › Integrations. */
export const addGateway = (
  orgId: string,
  name: string,
  {
    integrationName = 'QPay',
    status = 'active',
  }: { integrationName?: string; status?: PaymentGateway['status'] } = {},
) => {
  const gateway: PaymentGateway = {
    id: randomUUID(),
    key: 'test',
    ownerId: null,
    name,
    settings: {},
    status,
    createdAt: now(),
    integrationName,
    pays: 'bank-qr',
  };

  gatewaysOf(orgId).push(gateway);

  return gateway;
};

/** The gateway removed from core's Settings › Integrations. */
export const removeGateway = (orgId: string, id: string) => {
  gatewaysByOrg.set(
    orgId,
    gatewaysOf(orgId).filter((gateway) => gateway.id !== id),
  );
};

interface NewInvoice {
  gatewayId?: string;
  ebarimtId?: string;
  amount: number;
  currency?: string;
  description: string;
  referenceType: string;
  referenceId: string;
  metadata?: Record<string, unknown>;
  lines?: InvoiceLineInput[];
  taxBuyer?: TaxBuyer;
  taxReceipt?: boolean;
  dedupeKey?: string;
  expiresInMinutes?: number;
  returnUrl?: string;
}

const deduped = new Map<string, Invoice>();

const returnUrls = new Map<string, string>();

/** Where the invoice's card page sends the payer back, as its maker asked. */
export const returnUrlOf = (invoiceId: string) => returnUrls.get(invoiceId);

const onNextInvoice = new Map<string, () => Promise<unknown>>();

/** Runs `meanwhile` while core makes the organisation's next invoice, before it answers. */
export const whileInvoicing = (orgId: string, meanwhile: () => Promise<unknown>) => {
  onNextInvoice.set(orgId, meanwhile);
};

const refunds = new Map<string, Refund[]>();
const refundKeys = new Map<string, Refund>();
const onRefund = new Map<string, () => Promise<'failed' | 'lost-response' | undefined>>();

export const whileRefunding = (
  orgId: string,
  run: () => Promise<'failed' | 'lost-response' | undefined>,
) => {
  onRefund.set(orgId, run);
};

const refundIn = async (
  orgId: string,
  {
    id,
    amount,
    reason,
    manual,
    dedupeKey,
  }: { id: string; amount?: number; reason: string; manual?: boolean; dedupeKey?: string },
) => {
  const invoice = coreInvoices(orgId).find((row) => row.id === id);

  if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

  const key = `${id}:${dedupeKey}`;
  const same = dedupeKey ? refundKeys.get(key) : undefined;

  if (same) return { refund: same, invoice: structuredClone(invoice) };

  const left = (invoice.paidAmount ?? 0) - invoice.refundedAmount;
  const refunded = amount ?? left;

  if (refunded < 1 || refunded > left) throw new ORPCError('NOT_REFUNDABLE', { status: 409 });

  const pending = onRefund.get(orgId);

  onRefund.delete(orgId);

  const result = await pending?.();
  const succeeded = result !== 'failed';

  const refund = {
    id: randomUUID(),
    invoiceId: id,
    amount: refunded,
    pointsAmount: null,
    reason,
    method: manual ? ('manual' as const) : ('gateway' as const),
    status: succeeded ? ('succeeded' as const) : ('failed' as const),
    error: succeeded ? null : 'Gateway outcome unknown',
    requestedByType: 'plugin' as const,
    requestedBy: 'tms',
    createdAt: now(),
  };

  if (succeeded) {
    invoice.refundedAmount += refunded;

    if (invoice.refundedAmount === invoice.paidAmount) invoice.status = 'refunded';
  }

  refunds.set(id, [...(refunds.get(id) ?? []), refund]);

  if (dedupeKey) refundKeys.set(key, refund);

  if (result === 'lost-response') throw new Error('Core response interrupted after commit');

  return { refund, invoice: structuredClone(invoice) };
};

/** A payment taken outside a gateway: core keeps it as an invoice paid at once. */
const recordPaymentIn =
  (orgId: string, invoices: Invoice[]) =>
  async ({
    method,
    ...input
  }: Omit<NewInvoice, 'gatewayId' | 'expiresInMinutes'> & {
    method: 'cash' | 'card' | 'transfer';
  }) => {
    const same = input.dedupeKey && deduped.get(`${orgId}:${input.dedupeKey}`);

    if (same) return structuredClone(same);

    const at = now();

    const invoice: Invoice = {
      id: randomUUID(),
      gatewayId: null,
      method,
      methodSplit: null,
      pointsAmount: null,
      source: 'tms',
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      referenceNumber: null,
      amount: input.amount,
      currency: input.currency ?? 'MNT',
      description: input.description,
      status: 'paid',
      payment: {
        qrText: null,
        qrImage: null,
        shortUrl: null,
        links: [],
        inApp: null,
        bankTransfer: null,
      },
      metadata: input.metadata ?? {},
      lines: [],
      taxBuyer: input.taxBuyer ?? null,
      taxReceipt: input.taxReceipt ?? true,
      ebarimtId: input.ebarimtId ?? null,
      paidAmount: input.amount,
      refundedAmount: 0,
      expiresAt: at,
      paidAt: at,
      createdAt: at,
      gatewayKind: null,
      refundable: { amount: 0, gateway: 'none' },
    };

    invoices.push(invoice);

    if (input.dedupeKey) deduped.set(`${orgId}:${input.dedupeKey}`, invoice);

    return structuredClone(invoice);
  };

const getInvoiceIn =
  (invoices: Invoice[]) =>
  async ({ id }: { id: string }) => {
    const invoice = invoices.find((row) => row.id === id);

    if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

    const amount =
      invoice.status === 'paid' ? (invoice.paidAmount ?? 0) - invoice.refundedAmount : 0;

    return structuredClone({ ...invoice, refundable: { ...invoice.refundable, amount } });
  };

const listRefundsIn =
  (invoices: Invoice[]) =>
  async ({ id }: { id: string }) => ({
    data: invoices.some((row) => row.id === id) ? structuredClone(refunds.get(id) ?? []) : [],
  });

const cancelInvoiceIn =
  (invoices: Invoice[]) =>
  async ({ id }: { id: string }) => {
    const invoice = invoices.find((row) => row.id === id);

    if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

    if (invoice.status !== 'pending') throw new ORPCError('NOT_PENDING', { status: 409 });

    invoice.status = 'cancelled';

    return structuredClone(invoice);
  };

export const paymentsOf = (orgId: string) => {
  const invoices = coreInvoices(orgId);

  return {
    gateways: async () => ({ data: structuredClone(gatewaysOf(orgId)) }),
    createInvoice: async (input: NewInvoice) => {
      const same = input.dedupeKey && deduped.get(`${orgId}:${input.dedupeKey}`);

      if (same) return structuredClone(same);

      if (refuses(orgId, input.currency)) throw new ORPCError('CURRENCY_NOT_SUPPORTED');

      if (input.gatewayId && !gatewaysOf(orgId).some((row) => row.id === input.gatewayId)) {
        throw new ORPCError('NOT_FOUND', { status: 404 });
      }

      if (input.ebarimtId && !ebarimtConfigsOf(orgId).some((row) => row.id === input.ebarimtId)) {
        throw new ORPCError('NOT_FOUND', { status: 404 });
      }

      const lines = (input.lines ?? []).map((line) => ({
        productId: line.productId ?? null,
        name: line.name ?? '',
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        amount: Math.round(line.quantity * line.unitPrice),
        plugin: line.plugin ?? null,
      }));

      if (lines.length && lines.reduce((sum, line) => sum + line.amount, 0) !== input.amount) {
        throw new ORPCError('LINES_MISMATCH', { status: 400 });
      }

      const invoice: Invoice = {
        id: randomUUID(),
        gatewayId: input.gatewayId ?? 'gateway',
        method: 'gateway',
        methodSplit: null,
        pointsAmount: null,
        source: 'tms',
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        referenceNumber: null,
        amount: input.amount,
        currency: input.currency ?? 'MNT',
        description: input.description,
        status: 'pending',
        payment: {
          qrText: null,
          qrImage: null,
          shortUrl: null,
          links: [],
          inApp: null,
          bankTransfer: null,
        },
        metadata: input.metadata ?? {},
        lines,
        taxBuyer: input.taxBuyer ?? null,
        taxReceipt: input.taxReceipt ?? true,
        ebarimtId: input.ebarimtId ?? null,
        paidAmount: null,
        refundedAmount: 0,
        expiresAt: new Date(Date.now() + (input.expiresInMinutes ?? 30) * 60_000).toISOString(),
        paidAt: null,
        createdAt: now(),
        gatewayKind: 'test',
        refundable: { amount: 0, gateway: 'partial' },
      };

      invoices.push(invoice);

      if (input.returnUrl) returnUrls.set(invoice.id, input.returnUrl);

      if (input.dedupeKey) deduped.set(`${orgId}:${input.dedupeKey}`, invoice);

      const meanwhile = onNextInvoice.get(orgId);

      onNextInvoice.delete(orgId);
      await meanwhile?.();

      return structuredClone(invoice);
    },
    recordPayment: recordPaymentIn(orgId, invoices),
    getInvoice: getInvoiceIn(invoices),
    refunds: listRefundsIn(invoices),
    refund: (input: Parameters<typeof refundIn>[1]) => refundIn(orgId, input),
    cancelInvoice: cancelInvoiceIn(invoices),
  };
};

/** The customer pays the invoice in full; core issues its tax receipt when eBarimt is on and the invoice wants one. */
export const payInvoice = (orgId: string, id: string, receipt: Partial<EbarimtReceipt> = {}) => {
  const invoice = coreInvoices(orgId).find((row) => row.id === id);

  if (!invoice) throw new Error(`no invoice ${id}`);

  Object.assign(invoice, { status: 'paid', paidAmount: invoice.amount, paidAt: now() });

  const state = ebarimtState(orgId);

  return state.on && invoice.taxReceipt ? putReceipt(state, invoice, receipt) : null;
};
