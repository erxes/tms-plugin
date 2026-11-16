import { date, index, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { table } from '../table.ts';

export const customers = table(
  'customers',
  {
    orgId: text().notNull(),
    customerId: text().notNull(),
    firstName: text().notNull().default(''),
    lastName: text().notNull().default(''),
    phone: text(),
    email: text(),
    syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    birthDate: date({ mode: 'string' }),
    nationality: text().notNull().default(''),
    documentType: text().notNull().default(''),
    documentNumber: text().notNull().default(''),
    documentExpiry: date({ mode: 'string' }),
    emergencyContact: text().notNull().default(''),
    dietaryRequirements: text().notNull().default(''),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ columns: [t.orgId, t.customerId], name: 'tms_customers_pkey' }),
    index('tms_customers_org_name_idx').on(t.orgId, t.lastName, t.firstName),
    index('tms_customers_org_document_idx').on(t.orgId, t.documentNumber),
  ],
);
