import { DrizzleQueryError, eq } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { itineraries, itineraryDays, tours } from '#/db/schema/catalog.ts';
import { addFile } from '#/test/fake-files.ts';
import { ALL, type Client, clientAs, newOrg, openDeparture, where } from '#/test/helpers.ts';

const lake = {
  name: 'Lake Khuvsgul',
  durationDays: 2,
  currency: 'MNT',
  description: 'Two days by the lake.',
};

const publishItinerary = async (client: Client, tourId: string, days: number[]) => {
  const draft = await client.itineraries.createDraft({ tourId });

  await client.itineraries.saveDays({
    id: draft.id,
    days: days.map((dayNumber) => ({ dayNumber, title: `Day ${dayNumber}` })),
  });

  return client.itineraries.publish({ id: draft.id });
};

/** A tour with everything publishing needs, published. */
const publishedTour = async (client: Client) => {
  const tour = await client.tours.create({ ...lake, market: 'domestic' });

  await publishItinerary(client, tour.id, [1, 2]);
  await client.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 500_000 });

  return client.tours.setStatus({ id: tour.id, status: 'published' });
};

const needsOf = async (client: Client, id: string) =>
  Object.fromEntries(
    (await client.tours.publishCheck({ id })).map((check) => [check.need, check.met]),
  );

/** The constraint a failed write broke, or the error when it wasn't a constraint. */
const brokenRule = async (write: () => Promise<unknown>) => {
  const error: unknown = await write().then(
    () => null,
    (failure: unknown) => failure,
  );

  const cause = error instanceof DrizzleQueryError ? error.cause : error;

  return cause instanceof DatabaseError ? cause.constraint : error;
};

describe('tour classification', () => {
  it('keeps the market and how the tour runs, scheduled until said otherwise', async () => {
    const client = clientAs(newOrg());
    const plain = await client.tours.create(lake);

    expect(plain).toMatchObject({ market: null, scheduling: 'scheduled' });

    const asked = await client.tours.create({
      ...lake,
      market: 'inbound',
      scheduling: 'on_request',
    });

    expect(asked).toMatchObject({ market: 'inbound', scheduling: 'on_request' });
    await expect(
      client.tours.update({ id: plain.id, market: 'outbound', scheduling: 'on_request' }),
    ).resolves.toMatchObject({ market: 'outbound', scheduling: 'on_request' });
    await expect(client.tours.update({ id: plain.id, market: null })).resolves.toMatchObject({
      market: null,
    });
  });

  it('filters the list by market and by how the tour runs', async () => {
    const client = clientAs(newOrg());

    await client.tours.create({ ...lake, market: 'inbound' });
    await client.tours.create({ ...lake, market: 'domestic', scheduling: 'on_request' });

    const inbound = await client.tours.list({ filter: where('subject.market', 'inbound') });

    const onRequest = await client.tours.list({
      filter: where('subject.scheduling', 'on_request'),
    });

    expect(inbound.items.map((tour) => tour.market)).toEqual(['inbound']);
    expect(onRequest.items.map((tour) => tour.market)).toEqual(['domestic']);
  });
});

describe('publishing a tour', () => {
  it('lists what publishing needs, and publishes once the tour has it all', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create({ ...lake, description: '' });

    expect(await needsOf(client, tour.id)).toEqual({
      description: false,
      market: false,
      itinerary: false,
      itineraryDays: false,
      price: false,
    });
    await expect(client.tours.setStatus({ id: tour.id, status: 'published' })).rejects.toThrow(
      'To publish, the tour needs a description; a market (inbound, outbound or domestic); a published itinerary; an adult price',
    );

    await client.tours.update({ id: tour.id, description: lake.description, market: 'inbound' });
    await publishItinerary(client, tour.id, [1, 2]);
    await client.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 500_000 });
    // A picture needs no words of its own.
    await client.media.add({ tourId: tour.id, fileId: addFile(org).id });

    expect(Object.values(await needsOf(client, tour.id))).toEqual([true, true, true, true, true]);
    await expect(
      client.tours.setStatus({ id: tour.id, status: 'published' }),
    ).resolves.toMatchObject({ status: 'published' });
  });

  it("needs the published itinerary to cover every day of the tour's length", async () => {
    const client = clientAs(newOrg());
    const tour = await client.tours.create({ ...lake, market: 'domestic' });

    await publishItinerary(client, tour.id, [1, 2]);
    await client.prices.create({ tourId: tour.id, passengerType: 'adult', amount: 500_000 });
    await client.tours.update({ id: tour.id, durationDays: 3 });

    expect(await needsOf(client, tour.id)).toMatchObject({
      itinerary: true,
      itineraryDays: false,
    });
    await expect(client.tours.setStatus({ id: tour.id, status: 'published' })).rejects.toThrow(
      'To publish, the tour needs a published itinerary for days 1 to 3',
    );
  });

  it('publishes an on-request tour with no departure at all', async () => {
    const client = clientAs(newOrg());
    const tour = await publishedTour(client);

    await client.tours.update({ id: tour.id, scheduling: 'on_request' });

    const onRequest = await client.tours.get({ id: tour.id });

    expect(onRequest).toMatchObject({ status: 'published', scheduling: 'on_request' });
    expect((await client.departures.list({ tourId: tour.id })).items).toEqual([]);
  });

  it('refuses an edit that would take away what a published tour needs', async () => {
    const client = clientAs(newOrg());
    const tour = await publishedTour(client);

    await expect(client.tours.update({ id: tour.id, description: '' })).rejects.toThrow(
      'A published tour must keep a description',
    );
    await expect(client.tours.update({ id: tour.id, durationDays: 3 })).rejects.toThrow(
      'A published tour must keep a published itinerary for days 1 to 3',
    );
    await expect(client.tours.get({ id: tour.id })).resolves.toMatchObject({
      description: lake.description,
      durationDays: 2,
    });

    // Unpublished, the same edits go through.
    await client.tours.setStatus({ id: tour.id, status: 'draft' });
    await expect(client.tours.update({ id: tour.id, durationDays: 3 })).resolves.toMatchObject({
      durationDays: 3,
    });
  });

  it('lets other edits through when a published tour already lacked something', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await publishedTour(client);

    // Published before a market was needed, as tours from before this rule were.
    await withOrg(org, (tx) => tx.update(tours).set({ market: null }).where(eq(tours.id, tour.id)));

    await expect(
      client.tours.update({ id: tour.id, name: 'Lake Khuvsgul by boat' }),
    ).resolves.toMatchObject({ name: 'Lake Khuvsgul by boat' });
  });

  it('keeps the market of a published tour', async () => {
    const client = clientAs(newOrg());
    const tour = await publishedTour(client);

    await expect(client.tours.update({ id: tour.id, market: null })).rejects.toThrow(
      'A published tour must keep a market (inbound, outbound or domestic)',
    );
    await expect(client.tours.update({ id: tour.id, market: 'inbound' })).resolves.toMatchObject({
      market: 'inbound',
    });
  });
});

describe('archiving a tour', () => {
  it('waits for its departures to finish or be cancelled', async () => {
    const client = clientAs(newOrg());
    const { tour, departure } = await openDeparture(client);

    await expect(client.tours.setStatus({ id: tour.id, status: 'archived' })).rejects.toThrow(
      `Complete or cancel its departures before archiving the tour: ${departure.code}`,
    );

    await client.departures.cancel({ id: departure.id, reason: 'Road closed' });

    await expect(
      client.tours.setStatus({ id: tour.id, status: 'archived' }),
    ).resolves.toMatchObject({ status: 'archived' });
  });

  it('archives a draft, and restores it as a draft', async () => {
    const client = clientAs(newOrg());
    const tour = await client.tours.create(lake);

    await expect(
      client.tours.setStatus({ id: tour.id, status: 'archived' }),
    ).resolves.toMatchObject({ status: 'archived' });
    await expect(client.tours.setStatus({ id: tour.id, status: 'draft' })).resolves.toMatchObject({
      status: 'draft',
    });
  });
});

describe('who may see and publish', () => {
  it("shows another organisation's tour to no one, and publishing needs its permission", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await publishedTour(client);
    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.tourManage]);
    const stranger = clientAs(newOrg());

    await expect(stranger.tours.publishCheck({ id: tour.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(viewer.tours.setStatus({ id: tour.id, status: 'draft' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs(
        org,
        ALL.filter((action) => action !== PERMISSIONS.view),
      ).tours.publishCheck({
        id: tour.id,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.tours.publishCheck({ id: tour.id })).resolves.toHaveLength(5);
  });
});

// Writes that skip the API, as a future bug or a script would: the database refuses them.
describe('a published itinerary in the database', () => {
  it('refuses changing, adding or removing its days, and changing the version', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const tour = await client.tours.create(lake);
    const published = await publishItinerary(client, tour.id, [1, 2]);

    const write = (
      change: (tx: Parameters<Parameters<typeof withOrg>[1]>[0]) => Promise<unknown>,
    ) => brokenRule(() => withOrg(org, change));

    expect(
      await write((tx) =>
        tx
          .update(itineraryDays)
          .set({ title: 'Rewritten' })
          .where(eq(itineraryDays.itineraryId, published.id)),
      ),
    ).toBe('tms_itineraries_published');
    expect(
      await write((tx) =>
        tx.insert(itineraryDays).values({
          orgId: org,
          itineraryId: published.id,
          dayNumber: 3,
          title: 'Extra day',
        }),
      ),
    ).toBe('tms_itineraries_published');
    expect(
      await write((tx) =>
        tx.delete(itineraryDays).where(eq(itineraryDays.itineraryId, published.id)),
      ),
    ).toBe('tms_itineraries_published');
    expect(
      await write((tx) =>
        tx.update(itineraries).set({ status: 'draft' }).where(eq(itineraries.id, published.id)),
      ),
    ).toBe('tms_itineraries_published');

    // Pointing a day at the supplier another was merged into still works.
    await withOrg(org, (tx) =>
      tx
        .update(itineraryDays)
        .set({ supplierId: 'kept-supplier' })
        .where(eq(itineraryDays.itineraryId, published.id)),
    );

    const days = await client.itineraries.get({ id: published.id });

    expect(days.days.map((day) => [day.title, day.supplierId])).toEqual([
      ['Day 1', 'kept-supplier'],
      ['Day 2', 'kept-supplier'],
    ]);
  });

  it('still lets a draft change freely', async () => {
    const client = clientAs(newOrg());
    const tour = await client.tours.create(lake);
    const draft = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'One' }] });
    await client.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Uno' }] });

    const saved = await client.itineraries.get({ id: draft.id });

    expect(saved.days.map((day) => day.title)).toEqual(['Uno']);
  });
});
