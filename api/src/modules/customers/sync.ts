import type { Customer } from '@erxes/core-contract';
import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { bookings, passengers } from '#/db/schema/bookings.ts';
import { customers } from '#/db/schema/customers.ts';
import { customerCopy, type TravelFields } from './link.ts';

export const refreshCustomer = (tx: Tx, customer: Customer) =>
  tx
    .update(customers)
    .set(customerCopy(customer))
    .where(
      and(
        eq(customers.customerId, customer.id),
        lt(customers.syncedAt, new Date(customer.updatedAt)),
      ),
    );

type Profile = typeof customers.$inferSelect;

const firstFilled = (profiles: Profile[]): TravelFields => {
  const from = <K extends keyof TravelFields>(key: K) =>
    profiles.find((profile) => profile[key])?.[key] ?? undefined;

  return {
    birthDate: from('birthDate'),
    nationality: from('nationality'),
    documentType: from('documentType'),
    documentNumber: from('documentNumber'),
    documentExpiry: from('documentExpiry'),
    emergencyContact: from('emergencyContact'),
    dietaryRequirements: from('dietaryRequirements'),
  };
};

export const mergeCustomers = async (tx: Tx, keepId: string, mergedIds: string[]) => {
  if (!mergedIds.length) return;

  const profiles = await tx
    .select()
    .from(customers)
    .where(inArray(customers.customerId, [keepId, ...mergedIds]))
    .orderBy(customers.createdAt);

  const kept = profiles.find((profile) => profile.customerId === keepId);
  const merged = profiles.filter((profile) => profile.customerId !== keepId);
  const [first, ...rest] = merged;

  if (first) {
    const spare = kept ? merged : rest;

    if (spare.length) {
      await tx.delete(customers).where(
        inArray(
          customers.customerId,
          spare.map((profile) => profile.customerId),
        ),
      );
    }

    await tx
      .update(customers)
      .set({ customerId: keepId, ...firstFilled(kept ? [kept, ...merged] : merged) })
      .where(eq(customers.customerId, kept ? keepId : first.customerId));
  }

  await tx
    .update(bookings)
    .set({ customerId: keepId })
    .where(inArray(bookings.customerId, mergedIds));
  await tx
    .update(passengers)
    .set({ customerId: keepId })
    .where(inArray(passengers.customerId, mergedIds));
};
