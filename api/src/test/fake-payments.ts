import { randomUUID } from 'node:crypto';
import type { EbarimtReceipt, Invoice, InvoiceLineInput, TaxBuyer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { ebarimtState, putReceipt } from './fake-ebarimt.ts';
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

interface NewInvoice {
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
}

const deduped = new Map<string, Invoice>();

export const paymentsOf = (orgId: string) => {
  const invoices = coreInvoices(orgId);

  return {
    createInvoice: async (input: NewInvoice) => {
      const same = input.dedupeKey && deduped.get(`${orgId}:${input.dedupeKey}`);

      if (same) return same;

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
        gatewayId: 'gateway',
        source: 'tms',
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        amount: input.amount,
        currency: input.currency ?? 'MNT',
        description: input.description,
        status: 'pending',
        payment: { qrText: null, qrImage: null, shortUrl: null, links: [] },
        metadata: input.metadata ?? {},
        lines,
        taxBuyer: input.taxBuyer ?? null,
        taxReceipt: input.taxReceipt ?? true,
        paidAmount: null,
        refundedAmount: 0,
        expiresAt: new Date(Date.now() + (input.expiresInMinutes ?? 30) * 60_000).toISOString(),
        paidAt: null,
        createdAt: now(),
        gatewayKind: 'test',
        refundable: { amount: 0, gateway: 'none' },
      };

      invoices.push(invoice);

      if (input.dedupeKey) deduped.set(`${orgId}:${input.dedupeKey}`, invoice);

      return invoice;
    },
    cancelInvoice: async ({ id }: { id: string }) => {
      const invoice = invoices.find((row) => row.id === id);

      if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

      if (invoice.status === 'pending') invoice.status = 'cancelled';

      return invoice;
    },
    getInvoice: async ({ id }: { id: string }) => {
      const invoice = invoices.find((row) => row.id === id);

      if (!invoice) throw new ORPCError('NOT_FOUND', { status: 404 });

      return invoice;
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
