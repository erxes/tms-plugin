import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { WAITLIST_JOB, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { holds } from '#/db/schema/bookings.ts';
import { runCronJob, runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { sentToCustomers } from '#/test/fake-team.ts';
import { type Client, clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

const offers = (org: string) =>
  sentToCustomers(org).filter((message) => message.kind === 'tms.waitlist.offered');

const customer = (org: string, firstName: string) =>
  addCustomer(org, { firstName, primaryEmail: `${firstName.toLowerCase()}@example.mn` }).id;

/** A departure of `capacity` seats with every seat booked, one booking per entry of `groups`. */
const fullDeparture = async (client: Client, groups: number[]) => {
  const capacity = groups.reduce((total, seats) => total + seats, 0);
  const { departure } = await openDeparture(client, capacity);

  const booked: { id: string }[] = [];

  for (const seats of groups) {
    booked.push(
      await client.bookings.create({ departureId: departure.id, passengers: people(seats) }),
    );
  }

  return { departure, booked };
};

/** Delivers the queued jobs until the chain they start is done: offers, then their notices. */
const settle = async (org: string) => {
  await runQueuedJobs(org);
  await runQueuedJobs(org);
};

describe('waitlist', () => {
  it('takes a traveller only when the departure cannot sell them the seats, in the order they came', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client, 3);
    const saraa = customer(org, 'Saraa');

    await expect(
      client.waitlist.add({ departureId: departure.id, customerId: saraa, seats: 2 }),
    ).rejects.toThrow(`Departure ${departure.code} still has the seats: book them instead`);

    await client.bookings.create({ departureId: departure.id, passengers: people(2) });

    const first = await client.waitlist.add({
      departureId: departure.id,
      customerId: saraa,
      seats: 2,
      note: 'Window seats',
    });

    const second = await client.waitlist.add({
      departureId: departure.id,
      customerId: customer(org, 'Tuul'),
      seats: 2,
    });

    await expect(
      client.waitlist.add({ departureId: departure.id, customerId: saraa, seats: 1 }),
    ).rejects.toThrow('Departure');
    await expect(
      client.waitlist.add({ departureId: departure.id, customerId: saraa, seats: 3 }),
    ).rejects.toThrow(`This traveller is already on the waitlist for ${departure.code}`);

    expect(await client.waitlist.list({ departureId: departure.id })).toMatchObject([
      { id: first.id, position: 1, status: 'waiting', seats: 2, note: 'Window seats' },
      { id: second.id, position: 2, status: 'waiting' },
    ]);
    expect((await client.departures.list({ tourId: departure.tourId })).items[0]).toMatchObject({
      waitlisted: 2,
    });

    await client.departures.close({ id: departure.id });
    await expect(
      client.waitlist.add({
        departureId: departure.id,
        customerId: customer(org, 'Nomin'),
        seats: 2,
      }),
    ).rejects.toThrow(`Departure ${departure.code} is not open for sale`);
  });

  it('offers freed seats to the first entries they fit, holds them and tells the traveller', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure, booked } = await fullDeparture(client, [2, 1]);
    const saraa = customer(org, 'Saraa');
    const tuul = customer(org, 'Tuul');

    const big = await client.waitlist.add({
      departureId: departure.id,
      customerId: saraa,
      seats: 2,
    });

    const small = await client.waitlist.add({
      departureId: departure.id,
      customerId: tuul,
      seats: 1,
    });

    await client.bookings.cancel({ id: booked[1]?.id ?? '', reason: 'Changed plans' });
    await settle(org);

    const [first, second] = await client.waitlist.list({ departureId: departure.id });

    expect(first).toMatchObject({ id: big.id, status: 'waiting', position: 1, holdId: null });
    expect(second).toMatchObject({ id: small.id, status: 'offered', position: 2 });
    expect(second?.offerExpiresAt?.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    await expect(client.holds.get({ id: second?.holdId ?? '' })).resolves.toMatchObject({
      seats: 1,
      live: true,
    });
    await expect(client.departures.get({ id: departure.id })).resolves.toMatchObject({
      availableSeats: 0,
    });
    expect(offers(org)).toMatchObject([
      {
        customerIds: [tuul],
        title: 'Gobi in three days: 1 суудал сул байна',
        entityType: 'tms.departure',
        entityId: departure.id,
        data: { waitlistId: small.id, holdId: second?.holdId },
      },
    ]);
    // Waiting on no channel: there is no website to open the offer on, so no link.
    expect(offers(org)[0]?.link).toBeUndefined();
  });

  it('says until when the seat is held in the organisation’s own time', async () => {
    const org = newOrg();
    const client = clientAs(org);

    await client.settings.update({ timezone: 'Asia/Ulaanbaatar' });

    const { departure, booked } = await fullDeparture(client, [1]);

    await client.waitlist.add({
      departureId: departure.id,
      customerId: customer(org, 'Saraa'),
      seats: 1,
    });
    await client.bookings.cancel({ id: booked[0]?.id ?? '', reason: 'Changed plans' });
    await settle(org);

    const [entry] = await client.waitlist.list({ departureId: departure.id });

    // Ulaanbaatar is eight hours ahead of UTC, all year.
    const local = new Date((entry?.offerExpiresAt?.getTime() ?? 0) + 8 * 3_600_000)
      .toISOString()
      .slice(0, 16)
      .replace('T', ' ');

    expect(offers(org)[0]?.body).toContain(local);
    expect(offers(org)[0]?.body).not.toContain('UTC');
  });

  it('lets a lapsed offer go and offers its seats to the next in line', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure, booked } = await fullDeparture(client, [1, 1]);

    await client.settings.update({ waitlistOfferHours: 2 });

    const late = await client.waitlist.add({
      departureId: departure.id,
      customerId: customer(org, 'Saraa'),
      seats: 1,
    });

    const next = await client.waitlist.add({
      departureId: departure.id,
      customerId: customer(org, 'Tuul'),
      seats: 1,
    });

    await client.bookings.cancel({ id: booked[0]?.id ?? '', reason: 'Ill' });
    await settle(org);

    const offered = await client.waitlist.list({ departureId: departure.id, status: 'offered' });

    expect(offered).toMatchObject([{ id: late.id }]);
    expect(offered[0]?.offerExpiresAt?.getTime()).toBeLessThan(Date.now() + 2 * 3_600_000 + 60_000);

    await withOrg(org, (tx) =>
      tx.update(holds).set({ expiresAt: sql`now() - interval '1 minute'` }),
    );

    await runCronJob(org, WAITLIST_JOB);

    expect(await client.waitlist.list({ departureId: departure.id })).toMatchObject([
      { id: late.id, status: 'expired', position: null },
      { id: next.id, status: 'offered', position: 1 },
    ]);
  });

  it('books an offer on its held seats and counts the entry converted', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure, booked } = await fullDeparture(client, [2]);
    const saraa = customer(org, 'Saraa');

    const entry = await client.waitlist.add({
      departureId: departure.id,
      customerId: saraa,
      seats: 2,
    });

    await expect(client.waitlist.convert({ id: entry.id, passengers: people(2) })).rejects.toThrow(
      'Only an entry with an open offer becomes a booking',
    );

    await client.bookings.cancel({ id: booked[0]?.id ?? '', reason: 'Ill' });
    await settle(org);

    const [offered] = await client.waitlist.list({ departureId: departure.id });
    const booking = await client.waitlist.convert({ id: entry.id, passengers: people(2) });

    expect(booking).toMatchObject({
      status: 'on_hold',
      holdId: offered?.holdId,
      customerId: saraa,
      departureId: departure.id,
    });
    expect(await client.waitlist.list({ departureId: departure.id })).toMatchObject([
      { id: entry.id, status: 'converted', bookingId: booking.id, position: null },
    ]);
    await expect(client.bookings.confirm({ id: booking.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
    expect((await client.departures.list({ tourId: departure.tourId })).items[0]).toMatchObject({
      waitlisted: 0,
      availableSeats: 0,
    });
  });

  it('waits for staff to offer when auto-offer is off, and frees an offer taken off the list', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure, booked } = await fullDeparture(client, [1, 2]);

    await client.settings.update({ waitlistAutoOffer: false });

    const pair = await client.waitlist.add({
      departureId: departure.id,
      customerId: customer(org, 'Saraa'),
      seats: 2,
    });

    const single = await client.waitlist.add({
      departureId: departure.id,
      customerId: customer(org, 'Tuul'),
      seats: 1,
    });

    await client.bookings.cancel({ id: booked[0]?.id ?? '', reason: 'Ill' });
    await settle(org);

    expect(
      (await client.waitlist.list({ departureId: departure.id })).map((row) => row.status),
    ).toEqual(['waiting', 'waiting']);
    expect(offers(org)).toEqual([]);

    await expect(client.waitlist.offer({ id: pair.id })).rejects.toThrow(
      `2 seats do not fit on ${departure.code} yet`,
    );
    await expect(client.waitlist.offer({ id: single.id })).resolves.toMatchObject({
      status: 'offered',
    });

    const removed = await client.waitlist.remove({ id: single.id });

    expect(removed).toMatchObject({ status: 'removed', position: null });
    await expect(client.holds.get({ id: removed.holdId ?? '' })).resolves.toMatchObject({
      status: 'released',
    });
    await expect(client.waitlist.remove({ id: single.id })).rejects.toThrow(
      'This entry is no longer on the waitlist',
    );
  });

  it('needs booking manage to change the waitlist; booking view reads it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await fullDeparture(client, [1]);

    const entry = await client.waitlist.add({
      departureId: departure.id,
      customerId: customer(org, 'Saraa'),
      seats: 1,
    });

    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.bookingView], 'viewer');

    await expect(viewer.waitlist.list({ departureId: departure.id })).resolves.toHaveLength(1);
    await expect(
      viewer.waitlist.add({
        departureId: departure.id,
        customerId: customer(org, 'Tuul'),
        seats: 1,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(viewer.waitlist.offer({ id: entry.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(viewer.waitlist.remove({ id: entry.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(clientAs(newOrg()).waitlist.list({ departureId: departure.id })).resolves.toEqual(
      [],
    );
  });
});
