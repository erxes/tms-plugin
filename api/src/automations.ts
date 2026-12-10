import type { PluginMember } from '@erxes/plugin-sdk';
import { desc, eq, sql } from 'drizzle-orm';
import express, { type Router } from 'express';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { bookings, holds, passengers } from '#/db/schema/bookings.ts';
import { channels, departures, tours } from '#/db/schema/catalog.ts';
import { customers } from '#/db/schema/customers.ts';
import { listings } from '#/db/schema/distribution.ts';
import { assignments, costs, resources, suppliers } from '#/db/schema/operations.ts';
import { tasks } from '#/db/schema/tasks.ts';
import { enquiries, quotations } from '#/db/schema/sales.ts';
import { waitlist } from '#/db/schema/waitlist.ts';

/**
 * The records an automation can pick (`recordType` on an event's id field): core's builder lists
 * them from `GET <api.url>/automations/records/<recordType>` with the member's session token,
 * and offers the run's own values of that type too.
 */
export const RecordType = z.enum([
  'tour',
  'departure',
  'booking',
  'passenger',
  'hold',
  'channel',
  'listing',
  'resource',
  'assignment',
  'task',
  'cost',
  'supplier',
  'enquiry',
  'quotation',
  'waitlist',
]);

export type RecordType = z.infer<typeof RecordType>;

/** A picker lists the newest of each type. */
const LIMIT = 500;

interface Choice {
  value: string;
  label: string;
}

const label = (...parts: ReturnType<typeof sql>[]) =>
  sql<string>`concat_ws(' · ', ${sql.join(parts, sql`, `)})`;

const RECORDS: Record<RecordType, { permission: Permission; list: (tx: Tx) => Promise<Choice[]> }> =
  {
    tour: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({ value: tours.id, label: label(sql`${tours.code}`, sql`${tours.name}`) })
          .from(tours)
          .where(eq(tours.kind, 'product'))
          .orderBy(desc(tours.createdAt))
          .limit(LIMIT),
    },
    departure: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({ value: departures.id, label: sql<string>`${departures.code}` })
          .from(departures)
          .orderBy(desc(departures.startDate))
          .limit(LIMIT),
    },
    booking: {
      permission: PERMISSIONS.bookingView,
      list: (tx) =>
        tx
          .select({ value: bookings.id, label: sql<string>`${bookings.number}` })
          .from(bookings)
          .orderBy(desc(bookings.createdAt))
          .limit(LIMIT),
    },
    passenger: {
      permission: PERMISSIONS.bookingView,
      list: (tx) =>
        tx
          .select({
            value: passengers.id,
            label: label(
              sql`${bookings.number}`,
              sql`trim(coalesce(${customers.firstName}, ${passengers.typedFirstName}) || ' ' || coalesce(${customers.lastName}, ${passengers.typedLastName}))`,
            ),
          })
          .from(passengers)
          .innerJoin(bookings, eq(bookings.id, passengers.bookingId))
          .leftJoin(customers, eq(customers.customerId, passengers.customerId))
          .orderBy(desc(passengers.createdAt))
          .limit(LIMIT),
    },
    hold: {
      permission: PERMISSIONS.bookingView,
      list: (tx) =>
        tx
          .select({ value: holds.id, label: label(sql`${departures.code}`, sql`${holds.seats}`) })
          .from(holds)
          .innerJoin(departures, eq(departures.id, holds.departureId))
          .orderBy(desc(holds.createdAt))
          .limit(LIMIT),
    },
    channel: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({ value: channels.id, label: sql<string>`${channels.name}` })
          .from(channels)
          .orderBy(channels.name)
          .limit(LIMIT),
    },
    listing: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({ value: listings.id, label: label(sql`${channels.name}`, sql`${tours.code}`) })
          .from(listings)
          .innerJoin(channels, eq(channels.id, listings.channelId))
          .innerJoin(tours, eq(tours.id, listings.tourId))
          .orderBy(desc(listings.createdAt))
          .limit(LIMIT),
    },
    resource: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({ value: resources.id, label: sql<string>`${resources.name}` })
          .from(resources)
          .orderBy(resources.name)
          .limit(LIMIT),
    },
    assignment: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({
            value: assignments.id,
            label: label(sql`${resources.name}`, sql`${departures.code}`),
          })
          .from(assignments)
          .innerJoin(resources, eq(resources.id, assignments.resourceId))
          .innerJoin(departures, eq(departures.id, assignments.departureId))
          .orderBy(desc(assignments.createdAt))
          .limit(LIMIT),
    },
    task: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({ value: tasks.id, label: label(sql`${departures.code}`, sql`${tasks.title}`) })
          .from(tasks)
          .innerJoin(departures, eq(departures.id, tasks.departureId))
          .orderBy(desc(tasks.createdAt))
          .limit(LIMIT),
    },
    cost: {
      permission: PERMISSIONS.costView,
      list: (tx) =>
        tx
          .select({
            value: costs.id,
            label: label(sql`${departures.code}`, sql`${costs.category}`),
          })
          .from(costs)
          .innerJoin(departures, eq(departures.id, costs.departureId))
          .orderBy(desc(costs.createdAt))
          .limit(LIMIT),
    },
    supplier: {
      permission: PERMISSIONS.view,
      list: (tx) =>
        tx
          .select({ value: suppliers.id, label: sql<string>`${suppliers.name}` })
          .from(suppliers)
          .orderBy(suppliers.name)
          .limit(LIMIT),
    },
    enquiry: {
      permission: PERMISSIONS.enquiryView,
      list: (tx) =>
        tx
          .select({
            value: enquiries.id,
            label: label(sql`'E-' || ${enquiries.number}`, sql`${enquiries.contactName}`),
          })
          .from(enquiries)
          .orderBy(desc(enquiries.createdAt))
          .limit(LIMIT),
    },
    quotation: {
      permission: PERMISSIONS.enquiryView,
      list: (tx) =>
        tx
          .select({
            value: quotations.id,
            label: label(
              sql`'E-' || ${enquiries.number}`,
              sql`'#' || ${quotations.option}`,
              sql`'v' || ${quotations.version}`,
            ),
          })
          .from(quotations)
          .innerJoin(enquiries, eq(enquiries.id, quotations.enquiryId))
          .orderBy(desc(quotations.createdAt))
          .limit(LIMIT),
    },
    waitlist: {
      permission: PERMISSIONS.bookingView,
      list: (tx) =>
        tx
          .select({
            value: waitlist.id,
            label: label(sql`${departures.code}`, sql`${waitlist.seats}`, sql`${waitlist.status}`),
          })
          .from(waitlist)
          .innerJoin(departures, eq(departures.id, waitlist.departureId))
          .orderBy(desc(waitlist.createdAt))
          .limit(LIMIT),
    },
  };

/** `GET /automations/records/:recordType` for the member `memberOf` signs in. */
export const automationRecordsRouter = (
  memberOf: (authorization: string | undefined) => Promise<PluginMember | null>,
): Router => {
  const router = express.Router();

  router.get('/automations/records/:recordType', async (req, res) => {
    const member = await memberOf(req.headers.authorization);

    if (!member) {
      res.status(401).json({ message: 'Send a session token for this plugin from core' });

      return;
    }

    const type = RecordType.safeParse(req.params.recordType);

    if (!type.success) {
      res.status(404).json({ message: 'No such record type' });

      return;
    }

    const { permission, list } = RECORDS[type.data];

    if (!member.can(permission)) {
      res.status(403).json({ message: `You need the ${permission} permission` });

      return;
    }

    res.json(await withOrg(member.orgId, list));
  });

  return router;
};
