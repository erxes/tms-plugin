import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { ATTENDANCE, BOOKING_STATUSES, bookings, passengers } from '#/db/schema/bookings.ts';
import { BOOKING_CHANNELS } from '#/db/schema/catalog.ts';
import { RELATIONS } from '#/relations.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

// Core's customer filter reads these views (the manifest's `relations`) and refuses one whose
// columns don't hold what the manifest says, as Postgres type categories: N, D, S, B.
const CATEGORY = {
  number: 'N',
  date: 'D',
  text: 'S',
  select: 'S',
  boolean: 'B',
  product: 'S',
} as const;

const columnsOf = async (orgId: string, view: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute<{ name: string; category: string; granted: boolean }>(sql`
      select a.attname as name, t.typcategory as category,
        has_table_privilege('erxes_core_reader', c.oid, 'SELECT') as granted
      from pg_class c
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      join pg_type t on t.oid = a.atttypid
      where c.relname = ${view} and c.relkind = 'v'`);

    return rows;
  });

const rowsOf = async (orgId: string, view: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute(sql`select * from ${sql.identifier(view)} order by 1, 2`);

    return rows;
  });

const byText = (a: unknown, b: unknown) => String(a).localeCompare(String(b));

const PRICE = {
  lines: [],
  subtotal: 500_000,
  discount: 0,
  total: 500_000,
  commissionPercent: 0,
  commission: 0,
  quotedAt: new Date().toISOString(),
};

/**
 * Bat booked through the API for himself and Od; then a booking of every status and channel
 * for Bat with a passenger of every attendance, and a walk-in booking with no customer.
 */
const seed = async (orgId: string) => {
  const client = clientAs(orgId);
  const { departure } = await openDeparture(client, 50);
  const bat = addCustomer(orgId, { firstName: 'Bat', primaryPhone: '99001122' });

  const booked = await client.bookings.create({
    departureId: departure.id,
    contactName: 'Bat',
    contactPhone: '99001122',
    passengers: [{ firstName: 'Bat', phone: '99001122' }, { firstName: 'Od' }],
  });

  await withOrg(orgId, async (tx) => {
    const base = {
      orgId,
      tourId: departure.tourId,
      departureId: departure.id,
      currency: 'MNT',
      price: PRICE,
      totalAmount: 500_000,
      createdBy: 'user',
    };

    const made = await tx
      .insert(bookings)
      .values([
        ...BOOKING_STATUSES.map((status, i) => ({
          ...base,
          number: `S-${i}`,
          customerId: bat.id,
          status,
          channel: BOOKING_CHANNELS[i % BOOKING_CHANNELS.length] ?? 'direct',
        })),
        { ...base, number: 'WALK-IN', typedName: 'Walk-in' },
      ])
      .returning({ id: bookings.id });

    await tx.insert(passengers).values(
      made.map((booking, i) => ({
        orgId,
        bookingId: booking.id,
        departureId: departure.id,
        customerId: i < made.length - 1 ? bat.id : null,
        attendance: ATTENDANCE[i % ATTENDANCE.length] ?? 'expected',
      })),
    );
  });

  return { bat, booked };
};

describe('customer relations: the views core’s customer filter reads', () => {
  it('has record_id and each field as the manifest types it, granted to core', async () => {
    const orgId = newOrg();
    const found: Record<string, Record<string, string | boolean | undefined>> = {};
    const wanted: Record<string, Record<string, string | boolean>> = {};

    for (const relation of RELATIONS) {
      const columns = new Map(
        (await columnsOf(orgId, relation.view)).map((column) => [column.name, column]),
      );

      const keys = ['record_id', ...relation.fields.map((field) => field.key)];

      found[relation.view] = {
        granted: columns.get('record_id')?.granted,
        ...Object.fromEntries(keys.map((key) => [key, columns.get(key)?.category])),
      };
      wanted[relation.view] = {
        granted: true,
        record_id: 'S',
        ...Object.fromEntries(relation.fields.map((field) => [field.key, CATEGORY[field.type]])),
      };
    }

    expect(found).toEqual(wanted);
  });

  it('reads every status as one of the filter’s choices', async () => {
    const orgId = newOrg();
    const seen: Record<string, unknown[]> = {};
    const options: Record<string, string[]> = {};

    await seed(orgId);

    for (const relation of RELATIONS) {
      const rows = await rowsOf(orgId, relation.view);

      for (const field of relation.fields) {
        if (field.type !== 'select') continue;

        const name = `${relation.view}.${field.key}`;

        seen[name] = [...new Set(rows.map((row) => row[field.key]))].toSorted(byText);
        options[name] = [...field.options].toSorted(byText);
      }
    }

    expect(seen).toEqual(options);
  });

  it('keeps to linked customers’ records in the organisation core filters', async () => {
    const orgId = newOrg();
    const other = newOrg();
    const { bat, booked } = await seed(orgId);

    await seed(other);

    const booking = await rowsOf(orgId, 'tms_customer_bookings');

    // The walk-in has no customer; the other organisation's bookings stay there.
    expect(booking).toHaveLength(BOOKING_STATUSES.length + 1);
    expect(new Set(booking.map((row) => row.org_id))).toEqual(new Set([orgId]));
    expect(new Set(booking.map((row) => row.record_id))).toEqual(new Set([bat.id]));
    expect(booking.find((row) => Number(row.total) === booked.totalAmount)).toMatchObject({
      tour: 'Gobi in three days',
      passengers: 2,
      currency: 'MNT',
    });

    // Od travelled on Bat's booking: a trip of his own, not a booking.
    const trips = await rowsOf(orgId, 'tms_customer_trips');

    expect(trips).toHaveLength(BOOKING_STATUSES.length + 2);
    expect(new Set(trips.map((row) => row.record_id)).size).toBe(2);
  });
});
