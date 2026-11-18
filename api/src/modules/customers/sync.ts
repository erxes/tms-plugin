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

/**
 * Core deleted the customer. Bookings and passengers stay, with the name, contact and travel
 * details TMS showed for them kept as typed values; they no longer point at the customer,
 * and the link job leaves them. A repeat finds nothing left to change.
 */
export const dropCustomer = async (tx: Tx, customerId: string) => {
  const [profile] = await tx.select().from(customers).where(eq(customers.customerId, customerId));
  const deletedAt = new Date();
  const name = profile ? `${profile.firstName} ${profile.lastName}`.trim() : '';

  await tx
    .update(bookings)
    .set({
      customerId: null,
      customerDeletedAt: deletedAt,
      typedName: name || undefined,
      typedEmail: profile?.email ?? undefined,
      typedPhone: profile?.phone ?? undefined,
    })
    .where(eq(bookings.customerId, customerId));
  await tx
    .update(passengers)
    .set({
      customerId: null,
      customerDeletedAt: deletedAt,
      ...(profile && {
        typedFirstName: profile.firstName,
        typedLastName: profile.lastName,
        typedEmail: profile.email ?? undefined,
        typedPhone: profile.phone ?? undefined,
        typedBirthDate: profile.birthDate ?? undefined,
        typedNationality: profile.nationality,
        typedDocumentType: profile.documentType,
        typedDocumentNumber: profile.documentNumber,
        typedDocumentExpiry: profile.documentExpiry ?? undefined,
        typedEmergencyContact: profile.emergencyContact,
        typedDietaryRequirements: profile.dietaryRequirements,
      }),
    })
    .where(eq(passengers.customerId, customerId));
  await tx.delete(customers).where(eq(customers.customerId, customerId));
};
