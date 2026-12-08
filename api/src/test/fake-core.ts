import { randomUUID } from 'node:crypto';
import type { Company, Customer, Product } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { ebarimtOf, ebarimtState } from './fake-ebarimt.ts';
import { coreInvoices, paymentsOf } from './fake-payments.ts';
import { type FakeField, fieldsOf } from './fake-fields.ts';
import { blankCompany, blankCustomer, blankProduct, later, now } from './fake-rows.ts';
import { teamFor } from './fake-team.ts';
import { portalsOf } from './fake-portals.ts';
import { fakeVault, reportIntegration } from './fake-vault.ts';

type Area = 'customers' | 'products' | 'companies';

interface OrgData {
  files: Map<string, string>;
  customers: Map<string, Customer>;
  products: Map<string, Product>;
  companies: Map<string, Company>;
  fields: Map<string, FakeField>;
  down: Set<Area>;
}

const orgs = new Map<string, OrgData>();

const dataOf = (orgId: string) => {
  let data = orgs.get(orgId);

  if (!data) {
    data = {
      files: new Map(),
      customers: new Map(),
      products: new Map(),
      companies: new Map(),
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
    lookup: async ({ ids }: { ids: string }) => {
      assertUp(data, 'products');

      return {
        data: ids.split(',').flatMap((id) => {
          const product = data.products.get(id);

          return product ? [product] : [];
        }),
      };
    },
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

/** Core's customers, products, companies, invoices, receipts, portals and vault in memory, per organisation: what the plugin reaches through `core.forOrg(orgId)`. */
export const fakeCore = {
  forOrg: (orgId: string) => {
    const data = dataOf(orgId);

    return {
      customers: customers(data),
      products: products(data),
      companies: companies(data),
      payments: paymentsOf(orgId),
      ebarimt: ebarimtOf(orgId, ebarimtState(orgId), coreInvoices(orgId)),
      dataValues: fieldsOf(data.fields),
      portals: portalsOf(orgId),
      secrets: fakeVault(orgId),
      files: {
        list: async ({ ids }: { ids: string }) => ({
          data: ids.split(',').flatMap((id) => {
            const contentType = data.files.get(id);

            return contentType ? [{ id, contentType }] : [];
          }),
        }),
        get: async ({ id }: { id: string }) => ({ id, downloadUrl: `https://files.test/${id}` }),
      },
      ...teamFor(orgId, (id) => data.customers.has(id)),
    };
  },
  registerManifest: async () => ({ ok: true as const }),
  reportIntegration,
};

export const addFile = (orgId: string, contentType = 'image/png') => {
  const id = randomUUID();
  dataOf(orgId).files.set(id, contentType);

  return id;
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

export const removeCustomer = (orgId: string, id: string) => {
  dataOf(orgId).customers.delete(id);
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

export const removeProduct = (orgId: string, id: string) => {
  dataOf(orgId).products.delete(id);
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
