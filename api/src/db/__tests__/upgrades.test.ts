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

it.each([
  '0029_itinerary_images',
  '0030_tour_translations',
  '0033_booking_retry_recovery',
  '0034_refund_attempts',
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

    const before = await rowsOf(old.adminUrl);
    await migrate(old.url);
    await migrate(fresh.url);
    const history = journal.map((m) => ({ hash: m.hash, createdAt: m.folderMillis }));
    expect(await recorded(old.adminUrl)).toEqual(history);
    expect(await schemaOf(old.adminUrl)).toEqual(await schemaOf(fresh.adminUrl));
    expect(await tenancyProblems(old.adminUrl)).toEqual([]);
    const after = await rowsOf(old.adminUrl);

    for (const [table, rows] of Object.entries(before)) expect(after[table]).toMatchObject(rows);
    await migrate(old.url);
    expect(await recorded(old.adminUrl)).toEqual(history);
    expect(await rowsOf(old.adminUrl)).toEqual(after);
  } finally {
    await Promise.all([old.drop(), fresh.drop()]);
  }
});
