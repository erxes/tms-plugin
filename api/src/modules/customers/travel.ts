import { eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { customers } from '#/db/schema/customers.ts';
import { callsCore, reads } from '#/orpc.ts';
import { Day, Id, Short, Text } from '../shared.ts';
import { linkCustomer, resolveCustomer } from './link.ts';

const travelColumns = {
  customerId: customers.customerId,
  birthDate: customers.birthDate,
  nationality: customers.nationality,
  documentType: customers.documentType,
  documentNumber: customers.documentNumber,
  documentExpiry: customers.documentExpiry,
  emergencyContact: customers.emergencyContact,
  dietaryRequirements: customers.dietaryRequirements,
};

const TravelDetails = createSelectSchema(customers).pick({
  customerId: true,
  birthDate: true,
  nationality: true,
  documentType: true,
  documentNumber: true,
  documentExpiry: true,
  emergencyContact: true,
  dietaryRequirements: true,
});

const Changes = z.object({
  customerId: Id,
  birthDate: Day.nullable().optional(),
  nationality: Short.optional(),
  documentType: Short.optional(),
  documentNumber: Short.optional(),
  documentExpiry: Day.nullable().optional(),
  emergencyContact: Short.optional(),
  dietaryRequirements: Text.optional(),
});

/** What TMS knows of a core customer it has not met yet. */
const unknownTraveller = (customerId: string) => ({
  customerId,
  birthDate: null,
  nationality: '',
  documentType: '',
  documentNumber: '',
  documentExpiry: null,
  emergencyContact: '',
  dietaryRequirements: '',
});

const travelOf = async (tx: Tx, customerId: string) => {
  const [row] = await tx
    .select(travelColumns)
    .from(customers)
    .where(eq(customers.customerId, customerId));

  return row ?? unknownTraveller(customerId);
};

/** A core customer's passport, birth date, nationality, emergency contact and diet. */
const travel = reads(PERMISSIONS.passengerPersonal)
  .input(z.object({ customerId: Id }))
  .output(TravelDetails)
  .handler(async ({ input, context: { tx } }) => travelOf(tx, input.customerId));

/** Saves them for the customer's next trips; the customer must exist in core. */
const saveTravel = callsCore(PERMISSIONS.passengerPersonal)
  .input(Changes)
  .output(TravelDetails)
  .handler(async ({ input: { customerId, ...fields }, context: { member } }) => {
    const customer = await resolveCustomer(member.orgId, { customerId });

    return withOrg(member.orgId, async (tx) => {
      await linkCustomer(tx, member.orgId, customer, fields);
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'tms.customer.travel_changed',
        targetType: 'customer',
        targetId: customer.id,
        changes: { fields: Object.keys(fields) },
      });

      return travelOf(tx, customer.id);
    });
  });

export const travelProcedures = { travel, saveTravel };
