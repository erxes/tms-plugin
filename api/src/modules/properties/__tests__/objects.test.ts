import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { OBJECTS } from '#/objects.ts';
import { addField } from '#/test/fake-core.ts';
import { clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

const rowsOf = (orgId: string, view: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute(sql`select id, custom_fields from ${sql.identifier(view)}`);

    return rows;
  });

describe('Data Extensions record views', () => {
  it('grants core every declared view with id and jsonb values', async () => {
    await withOrg(newOrg(), async (tx) => {
      for (const object of OBJECTS) {
        const { rows } = await tx.execute<{ name: string; type: string; granted: boolean }>(sql`
          select a.attname as name, t.typname as type,
            has_table_privilege('erxes_core_reader', c.oid, 'SELECT') as granted
          from pg_class c
          join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
          join pg_type t on t.oid = a.atttypid
          where c.relname = ${object.view} and c.relkind = 'v'`);

        expect(rows).toEqual(
          expect.arrayContaining([
            { name: 'id', type: 'text', granted: true },
            { name: 'custom_fields', type: 'jsonb', granted: true },
          ]),
        );
      }
    });
  });

  it('reads saved values by field id, includes empty records and isolates organisations', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);
    const field = addField(org, { recordType: 'tms.tour', type: 'text' });

    await client.properties.save({ type: 'tour', id: tour.id, patch: { [field.id]: 'Steppe' } });

    expect(await rowsOf(org, 'tms_tour_fields')).toEqual([
      { id: tour.id, custom_fields: { [field.id]: 'Steppe' } },
    ]);
    expect(await rowsOf(org, 'tms_departure_fields')).toEqual([
      { id: departure.id, custom_fields: {} },
    ]);
    expect(await rowsOf(newOrg(), 'tms_tour_fields')).toEqual([]);
  });
});
