import type { Customer } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { bookings, passengers } from '#/db/schema/bookings.ts';
import { inOrder } from '#/lib/sequence.ts';
import { filled, linkCustomer, type Person, resolveCustomer, splitName } from './link.ts';

const BATCH = 40;

const resolveTyped = (orgId: string, person: Person): Promise<Customer> =>
  resolveCustomer(orgId, person).catch((error: unknown) => {
    // Core refused the phone or email, or nothing was typed: link by the name alone.
    if (error instanceof ORPCError && error.status === 400) {
      return resolveCustomer(orgId, {
        firstName: person.firstName || 'Traveller',
        lastName: person.lastName,
        documentNumber: person.documentNumber,
      });
    }

    throw error;
  });

const unlinkedPassengers = (tx: Tx) =>
  tx
    .select()
    .from(passengers)
    // A traveller-only passenger is no core customer, by design: never made one here.
    .where(
      and(
        isNull(passengers.customerId),
        isNull(passengers.customerDeletedAt),
        eq(passengers.travellerOnly, false),
      ),
    )
    .orderBy(asc(passengers.createdAt), asc(passengers.id))
    .limit(BATCH);

const unlinkedBookings = (tx: Tx) =>
  tx
    .select({
      id: bookings.id,
      typedName: bookings.typedName,
      typedEmail: bookings.typedEmail,
      typedPhone: bookings.typedPhone,
      firstTraveller: sql<string | null>`(
        select p.customer_id from ${passengers} p
        where p.booking_id = ${bookings.id}
        order by p.created_at, p.id limit 1
      )`,
    })
    .from(bookings)
    .where(and(isNull(bookings.customerId), isNull(bookings.customerDeletedAt)))
    .orderBy(asc(bookings.createdAt), asc(bookings.id))
    .limit(BATCH);

const linkPassenger = async (
  orgId: string,
  row: Awaited<ReturnType<typeof unlinkedPassengers>>[number],
) => {
  const customer = await resolveTyped(orgId, {
    firstName: row.typedFirstName,
    lastName: row.typedLastName,
    phone: row.typedPhone,
    email: row.typedEmail,
    documentNumber: row.typedDocumentNumber,
  });

  await withOrg(orgId, async (tx) => {
    await linkCustomer(
      tx,
      orgId,
      customer,
      filled({
        birthDate: row.typedBirthDate,
        nationality: row.typedNationality,
        documentType: row.typedDocumentType,
        documentNumber: row.typedDocumentNumber,
        documentExpiry: row.typedDocumentExpiry,
        emergencyContact: row.typedEmergencyContact,
        dietaryRequirements: row.typedDietaryRequirements,
      }),
    );
    await tx
      .update(passengers)
      .set({ customerId: customer.id })
      .where(and(eq(passengers.id, row.id), isNull(passengers.customerId)));
  });
};

const linkBooking = async (
  orgId: string,
  row: Awaited<ReturnType<typeof unlinkedBookings>>[number],
) => {
  const typed = row.typedName || row.typedEmail || row.typedPhone;

  if (!typed && !row.firstTraveller) return 0;

  const customer = await resolveTyped(
    orgId,
    typed
      ? { ...splitName(row.typedName), phone: row.typedPhone, email: row.typedEmail }
      : { customerId: row.firstTraveller },
  );

  await withOrg(orgId, async (tx) => {
    await linkCustomer(tx, orgId, customer);
    await tx
      .update(bookings)
      .set({ customerId: customer.id })
      .where(and(eq(bookings.id, row.id), isNull(bookings.customerId)));
  });

  return 1;
};

export const linkTyped = async (orgId: string) => {
  const travellers = await withOrg(orgId, unlinkedPassengers);

  await inOrder(travellers, (row) => linkPassenger(orgId, row));

  const bookers = travellers.length ? [] : await withOrg(orgId, unlinkedBookings);
  let linked = travellers.length;

  await inOrder(bookers, async (row) => {
    linked += await linkBooking(orgId, row);
  });

  return linked;
};
