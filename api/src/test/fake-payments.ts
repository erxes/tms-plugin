import { randomUUID } from 'node:crypto';
import type {
  EbarimtReceipt,
  Invoice,
  InvoiceLineInput,
  PaymentGateway,
  TaxBuyer,
} from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { ebarimtConfigsOf, ebarimtState, putReceipt } from './fake-ebarimt.ts';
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

/** Refunds what is paid and not yet refunded, or `amount` of it; fully refunded, it says so. */
const refundIn =
  (invoices: Invoice[]) =>
  async ({ id, amount, reason }: { id: string; amount?: number; reason: string }) => {
    const invoice = invoices.find((row) => row.id === id);

    if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

    const left = (invoice.paidAmount ?? 0) - invoice.refundedAmount;
    const refunded = amount ?? left;

    if (refunded < 1 || refunded > left) throw new ORPCError('BAD_REQUEST', { status: 400 });

    invoice.refundedAmount += refunded;

    if (invoice.refundedAmount === invoice.paidAmount) invoice.status = 'refunded';

    return {
      refund: {
        id: randomUUID(),
        invoiceId: id,
        amount: refunded,
        reason,
        method: 'gateway' as const,
        status: 'succeeded' as const,
        error: null,
        requestedByType: 'plugin' as const,
        requestedBy: null,
        createdAt: now(),
      },
      invoice: structuredClone(invoice),
    };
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
      source: 'tms',
      referenceType: input.referenceType,
      referenceId: input.referenceId,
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

export const paymentsOf = (orgId: string) => {
  const invoices = coreInvoices(orgId);

  return {
    gateways: async () => ({ data: structuredClone(gatewaysOf(orgId)) }),
    createInvoice: async (input: NewInvoice) => {
      const same = input.dedupeKey && deduped.get(`${orgId}:${input.dedupeKey}`);

      if (same) return structuredClone(same);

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
        source: 'tms',
        referenceType: input.referenceType,
        referenceId: input.referenceId,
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
        refundable: { amount: 0, gateway: 'none' },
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
    getInvoice: async ({ id }: { id: string }) => {
      const invoice = invoices.find((row) => row.id === id);

      if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

      return structuredClone(invoice);
    },
    refund: refundIn(invoices),
    cancelInvoice: async ({ id }: { id: string }) => {
      const invoice = invoices.find((row) => row.id === id);

      if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

      if (invoice.status !== 'pending') throw new ORPCError('NOT_PENDING', { status: 409 });

      invoice.status = 'cancelled';

      return structuredClone(invoice);
    },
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
