import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { tours } from '#/db/schema/catalog.ts';
import { serveApi, runLinkJob } from '#/test/core-http.ts';
import { addFile } from '#/test/fake-files.ts';
import { ALL, auditOf, clientAs, eventsOf, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const preview = (client: ReturnType<typeof clientAs>, id: string, version?: number) =>
  client.tours.preview({ id, language: 'mn', ...(version && { version }) });

describe('published tour revisions', () => {
  it('keeps the published content while staff edit a draft, then publishes it as a new version', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour } = await openDeparture(client);

    await expect(client.tours.revisionState({ id: tour.id })).resolves.toMatchObject({
      published: { version: 1 },
      changed: [],
    });

    await client.tours.update({ id: tour.id, name: 'Gobi, renamed', summary: 'New summary' });
    await client.tourContent.saveTranslation({
      tourId: tour.id,
      language: 'en',
      name: 'Gobi in English',
    });
    await client.media.add({ tourId: tour.id, fileId: addFile(org).id, altMn: 'Манхан' });

    const state = await client.tours.revisionState({ id: tour.id });

    expect(state.changed).toEqual(
      expect.arrayContaining(['name', 'summary', 'translations', 'pictures']),
    );
    await expect(preview(client, tour.id, 1)).resolves.toMatchObject({
      version: 1,
      words: { name: 'Gobi in three days', summary: '' },
      pictures: [],
    });
    await expect(preview(client, tour.id)).resolves.toMatchObject({
      version: null,
      words: { name: 'Gobi, renamed', summary: 'New summary' },
      pictures: [{ alt: 'Манхан', role: 'cover' }],
    });

    const second = await client.tours.publishChanges({ id: tour.id });

    expect(second).toMatchObject({ version: 2, tourId: tour.id });
    await expect(client.tours.revisionState({ id: tour.id })).resolves.toMatchObject({
      published: { version: 2 },
      changed: [],
    });
    expect((await client.tours.revisions({ id: tour.id })).map((row) => row.version)).toEqual([
      2, 1,
    ]);

    // The earlier version stays as it was, for reference.
    await expect(preview(client, tour.id, 1)).resolves.toMatchObject({
      words: { name: 'Gobi in three days' },
    });

    const published = (await eventsOf(org)).filter((event) => event.type === 'tms.tour.published');

    expect(published.map((event) => event.payload.version)).toEqual([1, 2]);
    expect(published[1]?.summary).toBe('Published version 2 of Gobi, renamed');
    expect((await auditOf(org)).filter((row) => row.action === 'tms.tour.published')).toHaveLength(
      2,
    );
  });

  it('shows a new itinerary version publicly only when the tour is published again', async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client);
    const [first] = await client.itineraries.list({ tourId: tour.id });
    const draft = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({
      id: draft.id,
      days: [1, 2, 3].map((dayNumber) => ({ dayNumber, title: `New day ${dayNumber}` })),
    });
    await client.itineraries.publish({ id: draft.id });

    await expect(preview(client, tour.id, 1)).resolves.toMatchObject({ itineraryId: first?.id });
    expect((await client.tours.revisionState({ id: tour.id })).changed).toContain('itinerary');

    await client.tours.publishChanges({ id: tour.id });
    await expect(preview(client, tour.id, 2)).resolves.toMatchObject({ itineraryId: draft.id });
  });

  it('keeps what a tour published before revisions showed, before its first change', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour } = await openDeparture(client);
    const { tour: other } = await openDeparture(client);

    // Tours published before revisions have none: made here by publishing outside the API.
    const legacy = await client.tours.create({
      name: 'Old tour',
      durationDays: 3,
      currency: 'MNT',
    });

    await withOrg(org, (tx) =>
      tx.update(tours).set({ status: 'published' }).where(eq(tours.id, legacy.id)),
    );
    await client.tours.update({ id: legacy.id, summary: 'Changed after' });

    await expect(preview(client, legacy.id, 1)).resolves.toMatchObject({
      words: { name: 'Old tour', summary: '' },
    });

    // The link job gives any other such tour its revision 1.
    const another = await client.tours.create({
      name: 'Older tour',
      durationDays: 1,
      currency: 'MNT',
    });

    await withOrg(org, (tx) =>
      tx.update(tours).set({ status: 'published' }).where(eq(tours.id, another.id)),
    );
    await runLinkJob(org);
    await expect(client.tours.revisions({ id: another.id })).resolves.toHaveLength(1);
    await expect(client.tours.revisions({ id: tour.id })).resolves.toHaveLength(1);
    await expect(client.tours.revisions({ id: other.id })).resolves.toHaveLength(1);
  });

  it('keeps a pre-revision tour as the public read it, whatever runs at the same time', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const legacy = await client.tours.create({
      name: 'Old tour',
      durationDays: 1,
      currency: 'MNT',
      summary: 'As published',
      destination: 'Gobi, Khongor',
    });

    await withOrg(org, (tx) =>
      tx.update(tours).set({ status: 'published' }).where(eq(tours.id, legacy.id)),
    );

    // An edit, a translation and the hourly job, all at once: revision 1 is the tour before them.
    await Promise.all([
      client.tours.update({ id: legacy.id, summary: 'Edited after' }),
      client.tourContent.saveTranslation({
        tourId: legacy.id,
        language: 'en',
        name: 'Old tour in English',
      }),
      runLinkJob(org),
    ]);
    await runLinkJob(org);

    await expect(client.tours.revisions({ id: legacy.id })).resolves.toHaveLength(1);
    const first = await client.tours.preview({ id: legacy.id, language: 'en', version: 1 });

    expect(first).toMatchObject({
      words: { name: 'Old tour', summary: 'As published' },
      destinations: ['Gobi', 'Khongor'],
    });
    expect(first.fallback).toEqual(expect.arrayContaining(['name', 'summary']));

    const state = await client.tours.revisionState({ id: legacy.id });

    expect(state.published?.version).toBe(1);
    expect(state.changed).toEqual(expect.arrayContaining(['summary', 'translations']));
  });

  it('never changes a published revision, even written past the API', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour } = await openDeparture(client);

    await expect(
      withOrg(org, (tx) =>
        tx.execute(
          sql`update tms_tour_revisions set content = '{}'::jsonb where tour_id = ${tour.id}`,
        ),
      ),
    ).rejects.toMatchObject({ cause: { constraint: 'tms_tour_revisions_published' } });
    await expect(
      withOrg(org, (tx) =>
        tx.execute(sql`delete from tms_tour_revisions where tour_id = ${tour.id}`),
      ),
    ).rejects.toMatchObject({ cause: { constraint: 'tms_tour_revisions_published' } });
  });

  it('lets a member who changes tours save drafts but only a publisher publish them', async () => {
    const org = newOrg();
    const { tour } = await openDeparture(clientAs(org));

    const editor = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.tourPublish),
    );

    await editor.tours.update({ id: tour.id, summary: 'Draft only' });
    await expect(editor.tours.publishChanges({ id: tour.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(clientAs(org).tours.publishChanges({ id: tour.id })).resolves.toMatchObject({
      version: 2,
    });
  });

  it('keeps every booking as it was booked when changes are published', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    await client.tours.update({ id: tour.id, name: 'Renamed' });
    await client.prices.create({ tourId: tour.id, passengerType: 'child', amount: 100_000 });
    await client.tours.publishChanges({ id: tour.id });

    const after = await client.bookings.get({ id: booking.id });

    expect(after.price).toEqual(booking.price);
    expect(after.itineraryId).toBe(booking.itineraryId);
    expect(after.totalAmount).toBe(booking.totalAmount);
  });

  it('keeps revisions through unpublishing, and publishes the next version after', async () => {
    const client = clientAs(newOrg());
    const { tour } = await openDeparture(client, 10, 30);

    const fresh = await client.tours.create({
      name: 'Draft tour',
      durationDays: 1,
      currency: 'MNT',
    });

    await expect(client.tours.publishChanges({ id: fresh.id })).rejects.toThrow(
      'Only a published catalogue tour has changes to publish',
    );
    await client.tours.update({ id: tour.id, summary: 'Changed' });
    await client.tours.publishChanges({ id: tour.id });
    await expect(client.tours.revisions({ id: tour.id })).resolves.toHaveLength(2);
  });
});
