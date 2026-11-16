import { randomUUID } from 'node:crypto';
import type { Customer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

interface OrgData {
  customers: Map<string, Customer>;
  customersDown: boolean;
}

const orgs = new Map<string, OrgData>();

const dataOf = (orgId: string) => {
  let data = orgs.get(orgId);

  if (!data) {
    data = { customers: new Map(), customersDown: false };
    orgs.set(orgId, data);
  }

  return data;
};

const now = () => new Date().toISOString();

const later = () => new Date(Date.now() + 1000).toISOString();

const blankCustomer = (fields: Partial<Customer>): Customer => ({
  id: randomUUID(),
  firstName: null,
  middleName: null,
  lastName: null,
  avatarUrl: null,
  primaryEmail: null,
  emails: [],
  primaryPhone: null,
  phones: [],
  sex: null,
  birthDate: null,
  position: null,
  department: null,
  code: null,
  description: null,
  ownerId: null,
  state: 'customer',
  leadStageId: null,
  leadStageChangedAt: null,
  disqualifyReason: null,
  source: 'manual',
  sourceDetails: {},
  convertedAt: null,
  lastActivityAt: now(),
  tagIds: [],
  customFields: {},
  createdAt: now(),
  updatedAt: now(),
  ...fields,
});

const assertUp = (data: OrgData) => {
  if (data.customersDown) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};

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
    assertUp(data);

    const customer = data.customers.get(id);

    if (!customer) throw new ORPCError('NOT_FOUND', { status: 404 });

    return customer;
  },
  findOrCreate: async (input: NewCustomer) => {
    assertUp(data);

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
    assertUp(data);

    return save(data, input);
  },
});

/** Core's customers in memory, per organisation: what the plugin reaches through `core.forOrg(orgId)`. */
export const fakeCore = {
  forOrg: (orgId: string) => ({ customers: customers(dataOf(orgId)) }),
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

export const setCustomersDown = (orgId: string, down: boolean) => {
  dataOf(orgId).customersDown = down;
};
