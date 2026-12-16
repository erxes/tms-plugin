import { randomUUID } from 'node:crypto';
import type { EbarimtReceipt, EbarimtSettings, Invoice, TaxBuyer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { now } from './fake-rows.ts';

/** Core's eBarimt for one organisation: its receipts, and the companies the tax office knows. */
interface FakeEbarimt {
  on: boolean;
  receipts: EbarimtReceipt[];
  companies: Map<string, string>;
  /** The receipts core emailed, and where. */
  emails: { id: string; to: string }[];
}

const states = new Map<string, FakeEbarimt>();

const configsByOrg = new Map<string, EbarimtSettings[]>();

export const ebarimtConfigsOf = (orgId: string) => {
  let configs = configsByOrg.get(orgId);

  if (!configs) {
    configs = [];
    configsByOrg.set(orgId, configs);
  }

  return configs;
};

/** An eBarimt config on core's Settings › Integrations › eBarimt. */
export const addEbarimtConfig = (
  orgId: string,
  name: string,
  status: EbarimtSettings['status'] = 'active',
) => {
  const configs = ebarimtConfigsOf(orgId);

  const config: EbarimtSettings = {
    id: randomUUID(),
    name,
    isDefault: configs.length === 0,
    status,
    posApiUrl: 'http://posapi.test',
    taxpayerUrl: 'http://taxpayer.test',
    companyName: 'Tours LLC',
    merchantTin: '37000000000',
    posNo: '10001',
    districtCode: '3401',
    branchNo: '001',
    hasVat: true,
    vatPercent: 10,
    hasCityTax: false,
    cityTaxPercent: 0,
    classificationCode: '6511100',
    pointsAs: 'discount',
    createdAt: now(),
    updatedAt: now(),
  };

  configs.push(config);

  return config;
};

/** The config removed from core's eBarimt settings. */
export const removeEbarimtConfig = (orgId: string, id: string) => {
  configsByOrg.set(
    orgId,
    ebarimtConfigsOf(orgId).filter((config) => config.id !== id),
  );
};

export const ebarimtState = (orgId: string) => {
  let state = states.get(orgId);

  if (!state) {
    state = { on: true, receipts: [], companies: new Map(), emails: [] };
    states.set(orgId, state);
  }

  return state;
};

/** A company the tax office knows by its registration number. */
export const addTaxCompany = (orgId: string, companyNo: string, name: string) => {
  ebarimtState(orgId).companies.set(companyNo, name);
};

export const setEbarimtOn = (orgId: string, on: boolean) => {
  ebarimtState(orgId).on = on;
};

const buyerOf = (state: FakeEbarimt, buyer: TaxBuyer | null) => {
  const tin = buyer?.companyNo ? `${buyer.companyNo}000` : null;

  return {
    buyerType: buyer?.companyNo ? ('B2B_RECEIPT' as const) : ('B2C_RECEIPT' as const),
    customerTin: tin,
    customerName: buyer?.companyNo ? (state.companies.get(buyer.companyNo) ?? null) : null,
    consumerNo: buyer?.consumerNo ?? null,
  };
};

/** What core does when a paid invoice of an eBarimt plugin gets a receipt. */
export const putReceipt = (
  state: FakeEbarimt,
  invoice: Invoice,
  fields: Partial<EbarimtReceipt> = {},
) => {
  const receipt: EbarimtReceipt = {
    id: randomUUID(),
    invoiceId: invoice.id,
    settingsId: invoice.ebarimtId,
    kind: 'put',
    status: 'success',
    previousId: null,
    ...buyerOf(state, invoice.taxBuyer),
    totalAmount: invoice.paidAmount ?? invoice.amount,
    totalVat: Math.round((invoice.paidAmount ?? invoice.amount) / 11),
    totalCityTax: 0,
    billId: `bill-${randomUUID().slice(0, 8)}`,
    billDate: now(),
    qrData: 'qr',
    error: null,
    inactiveAt: null,
    createdAt: now(),
    updatedAt: now(),
    source: invoice.source,
    referenceType: invoice.referenceType,
    referenceId: invoice.referenceId,
    referenceNumber: invoice.referenceNumber,
    currency: invoice.currency,
    // Core sent it; a plugin's own recorded receipt is `recorded: true`.
    recorded: false,
    ...fields,
  };

  state.receipts.unshift(receipt);

  return receipt;
};

const coreError = (code: string, status: number) => new ORPCError(code, { status });

interface ReceiptQuery {
  invoiceId?: string;
  referenceId?: string;
  limit?: number;
}

interface BuyerChange {
  invoiceId: string;
  taxBuyer?: TaxBuyer;
  taxReceipt?: boolean;
}

/** Brings the paid invoice's receipt in line: returns it, replaces it, or issues one. */
const resync = (state: FakeEbarimt, invoice: Invoice) => {
  const issued = state.receipts.find(
    (receipt) => receipt.invoiceId === invoice.id && receipt.kind === 'put' && !receipt.inactiveAt,
  );

  if (issued) issued.inactiveAt = now();

  if (!invoice.taxReceipt) {
    if (issued) putReceipt(state, invoice, { kind: 'return', previousId: issued.id });

    return;
  }

  putReceipt(state, invoice, { previousId: issued?.id ?? null });
};

/** The receipts core emailed for the organisation, oldest first. */
export const emailedReceipts = (orgId: string) => ebarimtState(orgId).emails;

/** The receipt core would print or email: an issued one still in force, or core's error. */
const printable = (state: FakeEbarimt, id: string) => {
  if (!state.on) throw coreError('EBARIMT_NOT_SET_UP', 409);

  const receipt = state.receipts.find((row) => row.id === id);

  if (!receipt) throw coreError('NOT_FOUND', 404);

  if (receipt.kind !== 'put' || receipt.status !== 'success' || receipt.inactiveAt) {
    throw coreError('RECEIPT_NOT_PRINTABLE', 409);
  }

  return receipt;
};

export const ebarimtOf = (orgId: string, state: FakeEbarimt, invoices: Invoice[]) => ({
  configs: async () => ({ data: structuredClone(ebarimtConfigsOf(orgId)) }),
  printReceipt: async ({ id }: { id: string }) => {
    const receipt = printable(state, id);

    return {
      paperSize: '80mm' as const,
      html: `<!doctype html><html><body>${receipt.billId ?? ''}</body></html>`,
    };
  },
  emailReceipt: async ({ id, to }: { id: string; to: string }) => {
    printable(state, id);
    state.emails.push({ id, to });

    return { ok: true as const };
  },
  receipts: async ({ invoiceId, referenceId, limit = 30 }: ReceiptQuery) => {
    const rows = state.receipts
      .filter((receipt) => !invoiceId || receipt.invoiceId === invoiceId)
      .filter((receipt) => !referenceId || receipt.referenceId === referenceId);

    return {
      data: rows.slice(0, limit),
      pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
      totalCount: rows.length,
    };
  },
  setBuyer: async ({ invoiceId, ...change }: BuyerChange) => {
    if (!state.on) throw coreError('EBARIMT_NOT_SET_UP', 409);

    const invoice = invoices.find((row) => row.id === invoiceId);

    if (!invoice) throw coreError('NOT_FOUND', 404);

    if (change.taxBuyer?.companyNo && !state.companies.has(change.taxBuyer.companyNo)) {
      throw coreError('COMPANY_NOT_FOUND', 404);
    }

    Object.assign(invoice, change);
    resync(state, invoice);

    return { ok: true as const };
  },
});
