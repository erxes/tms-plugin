import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { sentToCustomers } from '#/test/fake-team.ts';
import { people } from '#/test/helpers.ts';
import { channelOnPortal, shop, text, tokens, usePortalApi } from './portal.ts';

serveApi();

const { at, asTraveller } = usePortalApi();

// The website's offer page reads the entry and confirms its hold as the signed-in traveller, acting
// as their guest (`X-Act-As: guest`), as the site's server does. Only they, on the channel they
// waited on, may take it, and taking it twice books once.

/** The portal API as the website calls it for a signed-in traveller. */
const asGuest = async (
  { key, token }: { key: string; token: string },
  path: string,
  body: unknown,
) => {
  const answer = await fetch(`${at.base}${path}`, {
    method: 'POST',
    headers: {
      'x-portal-token': key,
      'x-act-as': 'guest',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const parsed: unknown = await answer.json().catch(() => ({}));

  return {
    status: answer.status,
    id: typeof parsed === 'object' && parsed !== null && 'id' in parsed ? parsed.id : null,
  };
};

const travellerOn = async (org: string, customerId: string, portalId: string) => ({
  token: await tokens().customer(org, customerId, portalId),
  key: await tokens().portal(org, portalId),
});

const offered = async () => {
  const site = await shop(1);
  const saraa = addCustomer(site.org, { firstName: 'Saraa', primaryEmail: 'saraa@example.mn' });
  const me = await travellerOn(site.org, saraa.id, site.portalId);

  const booked = await site.client.bookings.create({
    departureId: site.departure.id,
    passengers: people(1),
  });

  const joined = await asTraveller(me, 'POST', '/me/waitlist', {
    departureId: site.departure.id,
    seats: 1,
  });

  await site.client.bookings.cancel({ id: booked.id, reason: 'Ill' });
  await runQueuedJobs(site.org);

  const entry = await asTraveller(me, 'GET', `/me/waitlist/${text(joined.body.id)}`);

  return { ...site, me, saraa, id: text(joined.body.id), holdId: text(entry.body.holdId) };
};

describe('a waitlist offer on the website', () => {
  it('reaches its traveller with a link that opens on the portal they waited on', async () => {
    const { org, saraa, id, portalId } = await offered();

    await runQueuedJobs(org);

    expect(
      sentToCustomers(org).filter((message) => message.kind === 'tms.waitlist.offered'),
    ).toEqual([
      expect.objectContaining({
        customerIds: [saraa.id],
        portalId,
        link: `/me/waitlist/${id}`,
      }),
    ]);
  });

  it('opens only for its traveller on its channel', async () => {
    const { org, client, saraa, id, holdId, portalId } = await offered();
    const tuul = addCustomer(org, { firstName: 'Tuul', primaryEmail: 'tuul@example.mn' });
    const other = await travellerOn(org, tuul.id, portalId);
    const confirm = { passengers: [{ firstName: 'Tuul' }] };

    expect((await asTraveller(other, 'GET', `/me/waitlist/${id}`)).status).toBe(404);
    expect((await asGuest(other, `/capacity-holds/${holdId}/confirm`, confirm)).status).toBe(404);

    // The same traveller, signed in on the company's other website: not there either.
    const partner = await channelOnPortal(org, client, 'Partner');
    const elsewhere = await travellerOn(org, saraa.id, partner.portalId);

    expect((await asTraveller(elsewhere, 'GET', `/me/waitlist/${id}`)).status).toBe(404);
    expect((await asGuest(elsewhere, `/capacity-holds/${holdId}/confirm`, confirm)).status).toBe(
      404,
    );
  });

  it('books once, however often it is taken', async () => {
    const { client, departure, me, id, holdId } = await offered();

    const confirm = {
      passengers: [{ firstName: 'Saraa' }],
      idempotencyKey: randomUUID(),
    };

    const first = await asGuest(me, `/capacity-holds/${holdId}/confirm`, confirm);
    const again = await asGuest(me, `/capacity-holds/${holdId}/confirm`, confirm);

    const fresh = await asGuest(me, `/capacity-holds/${holdId}/confirm`, {
      passengers: [{ firstName: 'Saraa' }],
    });

    expect(first.status).toBe(200);
    expect([again, fresh]).toEqual([
      { status: 200, id: first.id },
      { status: 200, id: first.id },
    ]);

    const after = await client.departures.get({ id: departure.id });

    expect({ confirmed: after.confirmedSeats, held: after.heldSeats }).toEqual({
      confirmed: 1,
      held: 0,
    });
    expect((await asTraveller(me, 'GET', `/me/waitlist/${id}`)).body).toMatchObject({
      status: 'converted',
      bookingId: first.id,
    });
  });
});
