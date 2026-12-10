import { expect, it } from 'vite-plus/test';
import { run, throwawayDatabase } from '#/test/databases.ts';
import {
  migrate,
  MIGRATIONS,
  migrationsIn,
  recorded,
  replay,
  rowsOf,
  schemaOf,
  tenancyProblems,
} from '#/test/migrations.ts';

const journal = migrationsIn(MIGRATIONS);

const imageFixture = `
  insert into tms_tours(id, org_id, code, name, duration_days, currency, created_by)
  values ('tour', 'org', 'TEST', 'Sample', 1, 'MNT', 'member');
  insert into tms_itineraries(id, org_id, tour_id, version, cover_image_id)
  values ('version', 'org', 'tour', 1, 'cover');
  insert into tms_itinerary_days(id, org_id, itinerary_id, day_number, title, image_ids)
  values ('day', 'org', 'version', 1, 'Arrival', array['photo']);
  update tms_itineraries set status='published' where id='version';`;

const oldEnquiry = `
  insert into tms_enquiries(id, org_id, number, customer_id, market, created_by)
  values ('enquiry', 'org', 1, 'customer', 'inbound', 'member');`;

const oldCosts = `
  insert into tms_departures(id, org_id, tour_id, itinerary_id, code, start_date, end_date, capacity, created_by)
  values ('departure', 'org', 'tour', 'version', 'D1', '2030-01-01', '2030-01-01', 8, 'member');
  insert into tms_costs(id, org_id, departure_id, category, currency, planned_quantity, planned_unit_cost, created_by)
  values ('planned', 'org', 'departure', 'other', 'USD', 1, 100, 'member');
  insert into tms_costs(id, org_id, departure_id, category, currency, planned_quantity, planned_unit_cost, created_by,
    exchange_rate, actual_quantity, actual_unit_cost, status)
  values ('approved', 'org', 'departure', 'other', 'JPY', 2, 5000, 'member', 23.45, 3, 6000, 'approved');`;

it.each([
  '0029_itinerary_images',
  '0030_tour_translations',
  '0033_booking_retry_recovery',
  '0034_refund_attempts',
  '0035_website_enquiries',
])('keeps existing content and migration hashes when upgrading %s', async (tag) => {
  const old = await throwawayDatabase();
  const fresh = await throwawayDatabase();

  try {
    const index = journal.findIndex((item) => item.tag === tag);
    expect(index).toBeGreaterThan(0);
    await replay(old.url, journal.slice(0, index + 1));
    await run(old.adminUrl, imageFixture);

    if (tag === '0030_tour_translations') {
      await run(
        old.adminUrl,
        `insert into tms_settings(id,org_id,languages) values ('settings','org',array['de']);
    insert into tms_translations(id,org_id,object_type,object_id,language,title)
    values ('translation','org','itinerary_day','day','de','Ankunft')`,
      );
    }

    if (tag === '0034_refund_attempts') await run(old.adminUrl, oldEnquiry);

    if (tag === '0035_website_enquiries') await run(old.adminUrl, oldCosts);

    const before = await rowsOf(old.adminUrl);
    await migrate(old.url);
    await migrate(fresh.url);
    const history = journal.map((m) => ({ hash: m.hash, createdAt: m.folderMillis }));
    expect(await recorded(old.adminUrl)).toEqual(history);
    expect(await schemaOf(old.adminUrl)).toEqual(await schemaOf(fresh.adminUrl));
    expect(await tenancyProblems(old.adminUrl)).toEqual([]);
    const after = await rowsOf(old.adminUrl);

    for (const [table, rows] of Object.entries(before)) expect(after[table]).toMatchObject(rows);

    const expectedCosts =
      tag === '0035_website_enquiries'
        ? [
            {
              id: 'approved',
              exchange_rate: 23.45,
              planned_rate_verified: false,
              actual_exchange_rate: null,
            },
            {
              id: 'planned',
              exchange_rate: 1,
              planned_rate_verified: false,
              actual_exchange_rate: null,
            },
          ]
        : [];

    expect(after.tms_costs).toMatchObject(expectedCosts);
    await migrate(old.url);
    expect(await recorded(old.adminUrl)).toEqual(history);
    expect(await rowsOf(old.adminUrl)).toEqual(after);
  } finally {
    await Promise.all([old.drop(), fresh.drop()]);
  }
});
