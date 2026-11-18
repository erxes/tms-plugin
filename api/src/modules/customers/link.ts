import type { Customer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { inOrder } from '#/lib/sequence.ts';
import { refuse } from '../shared.ts';

export interface Person {
  customerId?: string | null;
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  documentNumber?: string;
}

export type TravelFields = Partial<
  Pick<
    typeof customers.$inferInsert,
    | 'birthDate'
    | 'nationality'
    | 'documentType'
    | 'documentNumber'
    | 'documentExpiry'
    | 'emergencyContact'
    | 'dietaryRequirements'
  >
>;

export const filled = (fields: TravelFields): TravelFields => ({
  birthDate: fields.birthDate || undefined,
  nationality: fields.nationality || undefined,
  documentType: fields.documentType || undefined,
  documentNumber: fields.documentNumber || undefined,
  documentExpiry: fields.documentExpiry || undefined,
  emergencyContact: fields.emergencyContact || undefined,
  dietaryRequirements: fields.dietaryRequirements || undefined,
});

export const splitName = (name: string) => {
  const [firstName = '', ...rest] = name.trim().split(/\s+/);

  return { firstName, lastName: rest.join(' ') };
};

const refused = (error: unknown): never => {
  if (error instanceof ORPCError && error.status < 500) {
    throw error.code === 'NOT_FOUND'
      ? refuse('BAD_REQUEST', 'No such customer in erxes', {}, { cause: error })
      : refuse(
          'BAD_REQUEST',
          'erxes refused this customer: {{message}}',
          { message: error.message },
          {
            cause: error,
          },
        );
  }

  throw refuse(
    'SERVICE_UNAVAILABLE',
    'erxes customers could not be reached. Try again shortly.',
    {},
    {
      cause: error,
    },
  );
};

const getCustomer = (orgId: string, id: string): Promise<Customer> =>
  core.forOrg(orgId).customers.get({ id }).catch(refused);

const byDocument = (orgId: string, documentNumber: string) =>
  withOrg(orgId, async (tx) => {
    const [known] = await tx
      .select({ customerId: customers.customerId })
      .from(customers)
      .where(eq(customers.documentNumber, documentNumber))
      .limit(1);

    return known?.customerId;
  });

export const resolveCustomer = async (orgId: string, person: Person): Promise<Customer> => {
  if (person.customerId) return getCustomer(orgId, person.customerId);

  const name = {
    ...(person.firstName && { firstName: person.firstName }),
    ...(person.lastName && { lastName: person.lastName }),
  };

  if (person.phone || person.email) {
    const { customer } = await core
      .forOrg(orgId)
      .customers.findOrCreate({
        ...name,
        ...(person.phone && { primaryPhone: person.phone }),
        ...(person.email && { primaryEmail: person.email }),
        state: 'customer',
      })
      .catch(refused);

    return customer;
  }

  const known = person.documentNumber ? await byDocument(orgId, person.documentNumber) : undefined;

  if (known) return getCustomer(orgId, known);

  if (!person.firstName && !person.lastName) {
    throw refuse('BAD_REQUEST', 'A name, a phone or an email is needed');
  }

  return core
    .forOrg(orgId)
    .customers.create({ ...name, state: 'customer' })
    .catch(refused);
};

const AT_ONCE = 8;

export const resolveCustomers = async (orgId: string, people: Person[]): Promise<Customer[]> => {
  const resolved: Customer[] = [];

  const groups = Array.from({ length: Math.ceil(people.length / AT_ONCE) }, (_, index) =>
    people.slice(index * AT_ONCE, (index + 1) * AT_ONCE),
  );

  await inOrder(groups, async (group) => {
    resolved.push(...(await Promise.all(group.map((person) => resolveCustomer(orgId, person)))));
  });

  return resolved;
};

export const customerCopy = (customer: Customer) => ({
  firstName: customer.firstName ?? '',
  lastName: customer.lastName ?? '',
  phone: customer.primaryPhone,
  email: customer.primaryEmail,
  syncedAt: new Date(customer.updatedAt),
});

export const linkCustomer = async (
  tx: Tx,
  orgId: string,
  customer: Customer,
  travel: TravelFields = {},
) => {
  const copy = customerCopy(customer);

  await tx
    .insert(customers)
    .values({ orgId, customerId: customer.id, ...copy, ...travel })
    .onConflictDoUpdate({
      target: [customers.orgId, customers.customerId],
      set: { ...copy, ...travel },
    });
};
