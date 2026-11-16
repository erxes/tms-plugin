import { randomUUID } from 'node:crypto';
import type { Company, Customer, Invoice, InvoiceLineInput, Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { type FakeField, fieldsOf } from './fake-fields.ts';
import { blankCompany, blankCustomer, blankProduct, later, now } from './fake-rows.ts';

type Area = 'customers' | 'products' | 'companies';

interface OrgData {
  customers: Map<string, Customer>;
  products: Map<string, Product>;
  companies: Map<string, Company>;
  invoices: Invoice[];
  fields: Map<string, FakeField>;
  down: Set<Area>;
}

const orgs = new Map<string, OrgData>();

const dataOf = (orgId: string) => {
  let data = orgs.get(orgId);

  if (!data) {
    data = {
      customers: new Map(),
      products: new Map(),
      companies: new Map(),
      invoices: [],
      fields: new Map(),
      down: new Set(),
    };
    orgs.set(orgId, data);
  }

  return data;
};

const assertUp = (data: OrgData, area: Area) => {
  if (data.down.has(area)) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};

const notFound = () => new ORPCError('NOT_FOUND', { status: 404 });

const taken = (field: string, id?: string) =>
  new ORPCError('TAKEN', { status: 409, message: 'taken', data: { field, id } });

interface NewCustomer {
  primaryPhone?: string;
  primaryEmail?: string;
  firstName?: string;
  lastName?: string;
}

const save = (data: OrgData, input: NewCustomer) => {
  const customer = blankCustomer({
    firstName: input.firstName ?? null,
    lastName: input.lastName ?? null,
    primaryPhone: input.primaryPhone ?? null,
    primaryEmail: input.primaryEmail ?? null,
    source: 'plugin',
  });

  data.customers.set(customer.id, customer);

  return customer;
};

const customers = (data: OrgData) => ({
  get: async ({ id }: { id: string }) => {
    assertUp(data, 'customers');

    const customer = data.customers.get(id);

    if (!customer) throw notFound();

    return customer;
  },
  findOrCreate: async (input: NewCustomer) => {
    assertUp(data, 'customers');

    if (!input.primaryPhone && !input.primaryEmail) {
      throw new ORPCError('INVALID_INPUT', {
        status: 400,
        message: 'an email or a phone is required',
      });
    }

    const known = [...data.customers.values()].find(
      (customer) =>
        (input.primaryPhone && customer.primaryPhone === input.primaryPhone) ||
        (input.primaryEmail && customer.primaryEmail === input.primaryEmail),
    );

    return known
      ? { customer: known, created: false }
      : { customer: save(data, input), created: true };
  },
  create: async (input: NewCustomer) => {
    assertUp(data, 'customers');

    return save(data, input);
  },
});

interface ProductInput {
  name?: string;
  code?: string;
  description?: string;
  currency?: string;
}

const productWithCode = (data: OrgData, code: string | undefined, self?: string) =>
  code
    ? [...data.products.values()].find(
        (product) => product.id !== self && product.code?.toLowerCase() === code.toLowerCase(),
      )
    : undefined;

const products = (data: OrgData) => {
  const get = async ({ id }: { id: string }) => {
    assertUp(data, 'products');

    const product = data.products.get(id);

    if (!product) throw notFound();

    return product;
  };

  const change = async (id: string, fields: Partial<Product>) => {
    const updated = { ...(await get({ id })), ...fields, updatedAt: later() };

    data.products.set(id, updated);

    return updated;
  };

  return {
    get,
    create: async (input: ProductInput & { kind: Product['kind'] }) => {
      assertUp(data, 'products');

      const other = productWithCode(data, input.code);

      if (other) throw taken('code', other.id);

      const product = blankProduct({ ...input, name: input.name ?? '', plugins: ['tms'] });

      data.products.set(product.id, product);

      return product;
    },
    update: async ({ id, ...input }: ProductInput & { id: string }) => {
      assertUp(data, 'products');

      const other = productWithCode(data, input.code, id);

      if (other) throw taken('code', other.id);

      return change(id, input);
    },
    archive: async ({ id }: { id: string }) =>
      change(id, { status: 'archived', archivedAt: now() }),
    restore: async ({ id }: { id: string }) => change(id, { status: 'active', archivedAt: null }),
  };
};

interface CompanyInput {
  primaryName?: string;
  primaryEmail?: string;
  primaryPhone?: string;
}

const companies = (data: OrgData) => {
  const get = async ({ id }: { id: string }) => {
    assertUp(data, 'companies');

    const company = data.companies.get(id);

    if (!company) throw notFound();

    return company;
  };

  return {
    get,
    create: async (input: CompanyInput & { primaryName: string }) => {
      assertUp(data, 'companies');

      const name = input.primaryName.trim().toLowerCase();

      if ([...data.companies.values()].some((c) => c.primaryName.toLowerCase() === name)) {
        throw taken('primaryName');
      }

      const company = blankCompany({
        primaryName: input.primaryName,
        primaryEmail: input.primaryEmail ?? null,
        primaryPhone: input.primaryPhone ?? null,
        source: 'plugin',
      });

      data.companies.set(company.id, company);

      return company;
    },
    list: async ({ search = '' }: { search?: string; limit?: number }) => {
      assertUp(data, 'companies');

      const found = [...data.companies.values()].filter((company) =>
        company.primaryName.toLowerCase().includes(search.toLowerCase()),
      );

      return {
        data: found,
        pageInfo: {
          hasNextPage: false,
          hasPreviousPage: false,
          startCursor: null,
          endCursor: null,
        },
        totalCount: found.length,
      };
    },
  };
};

interface NewInvoice {
  amount: number;
  currency?: string;
  description: string;
  referenceType: string;
  referenceId: string;
  metadata?: Record<string, unknown>;
  lines?: InvoiceLineInput[];
}

const payments = (data: OrgData) => ({
  createInvoice: async (input: NewInvoice) => {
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
      paidAmount: null,
      refundedAmount: 0,
      expiresAt: later(),
      paidAt: null,
      createdAt: now(),
      gatewayKind: 'test',
      refundable: { amount: 0, gateway: 'none' },
    };

    data.invoices.push(invoice);

    return invoice;
  },
});

/** Core's customers, products, companies and invoices in memory, per organisation: what the plugin reaches through `core.forOrg(orgId)`. */
export const fakeCore = {
  forOrg: (orgId: string) => {
    const data = dataOf(orgId);

    return {
      customers: customers(data),
      products: products(data),
      companies: companies(data),
      payments: payments(data),
      fields: fieldsOf(data.fields),
    };
  },
  registerManifest: async () => ({ ok: true as const }),
};

export const addCustomer = (orgId: string, fields: Partial<Customer>) => {
  const customer = blankCustomer(fields);

  dataOf(orgId).customers.set(customer.id, customer);

  return customer;
};

export const editCustomer = (orgId: string, id: string, fields: Partial<Customer>) => {
  const data = dataOf(orgId);
  const customer = data.customers.get(id);

  if (!customer) throw new Error(`no customer ${id}`);

  const updated = { ...customer, ...fields, updatedAt: later() };

  data.customers.set(id, updated);

  return updated;
};

export const coreCustomers = (orgId: string) => [...dataOf(orgId).customers.values()];

export const addProduct = (orgId: string, fields: Partial<Product>) => {
  const product = blankProduct(fields);

  dataOf(orgId).products.set(product.id, product);

  return product;
};

export const editProduct = (orgId: string, id: string, fields: Partial<Product>) => {
  const data = dataOf(orgId);
  const product = data.products.get(id);

  if (!product) throw new Error(`no product ${id}`);

  data.products.set(id, { ...product, ...fields, updatedAt: later() });
};

export const coreProducts = (orgId: string) => [...dataOf(orgId).products.values()];

export const addCompany = (orgId: string, fields: Partial<Company>) => {
  const company = blankCompany(fields);

  dataOf(orgId).companies.set(company.id, company);

  return company;
};

export const editCompany = (orgId: string, id: string, fields: Partial<Company>) => {
  const data = dataOf(orgId);
  const company = data.companies.get(id);

  if (!company) throw new Error(`no company ${id}`);

  data.companies.set(id, { ...company, ...fields, updatedAt: later() });
};

export const removeCompany = (orgId: string, id: string) => {
  dataOf(orgId).companies.delete(id);
};

export const coreCompanies = (orgId: string) => [...dataOf(orgId).companies.values()];

export const coreInvoices = (orgId: string) => dataOf(orgId).invoices;

export const addField = (orgId: string, field: Omit<FakeField, 'id'>) => {
  const added = { ...field, id: randomUUID() };

  dataOf(orgId).fields.set(added.id, added);

  return added;
};

export const setCoreDown = (orgId: string, area: Area, down: boolean) => {
  const { down: areas } = dataOf(orgId);

  if (down) areas.add(area);
  else areas.delete(area);
};
