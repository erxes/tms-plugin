import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { cancellationRequests } from '#/db/schema/requests.ts';
import { coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { eventsOf } from '#/test/helpers.ts';
import { signedIn, sites } from './access.ts';
import { text, usePortalApi } from './portal.ts';

// A signed-in traveller asks to cancel their booking; the office approves or declines. Asking
// cancels nothing and frees no seat; approving cancels the booking as staff do.

const { book, asTraveller, call } = usePortalApi();

/** A booking a signed-in traveller made and paid in full, and the calls on it. */
const paidBooking = async () => {
  const site = await sites();
  const traveller = await signedIn(site.org, site.portalId);
  const made = await book(site.key, site.departure.id, 2, traveller.token);
  const number = text(made.body.number);
  const id = text(made.body.id);
  const me = { key: site.key, token: traveller.token };

  await call(site.key, 'POST', `/bookings/${id}/confirm`);
  await asTraveller(me, 'POST', `/me/bookings/${number}/payments`, {});
  payInvoice(
    site.org,
    coreInvoices(site.org).find((invoice) => invoice.referenceId === id)?.id ?? '',
  );
  await asTraveller(me, 'POST', `/me/bookings/${number}/payments/refresh`);

  const ask = (reason = 'Family matters', who = me) =>
    asTraveller(who, 'POST', `/me/bookings/${number}/cancellation`, { reason });

  const show = (who = me) => asTraveller(who, 'GET', `/me/bookings/${number}/cancellation`);

  const requests = () =>
    withOrg(site.org, (tx) =>
      tx.select().from(cancellationRequests).where(eq(cancellationRequests.bookingId, id)),
    );

  return { ...site, me, id, number, ask, show, requests };
};

describe('a cancellation request', () => {
  it('shows the policy and the refund cancelling today would give, and cancels nothing when asked', async () => {
    const { client, id, show, ask, departure } = await paidBooking();
    const before = await client.departures.get({ id: departure.id });
    const shown = await show();

    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ requestable: true, request: null });
    expect(
      z.object({ percent: z.int(), amount: z.int() }).parse(shown.body.estimate).percent,
    ).toBeGreaterThanOrEqual(0);

    const asked = await ask();

    expect(asked.body).toMatchObject({ request: { status: 'pending', reason: 'Family matters' } });
    expect((await client.bookings.get({ id })).status).not.toBe('cancelled');
    expect((await client.departures.get({ id: departure.id })).availableSeats).toBe(
      before.availableSeats,
    );
  });

  it('makes one request however often or at once the traveller asks', async () => {
    const { ask, requests } = await paidBooking();

    const answers = await Promise.all([ask(), ask(), ask('Changed plans')]);

    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect(await requests()).toHaveLength(1);
  });

  it('is never another traveller’s, another website’s or a guest’s to make or read', async () => {
    const { org, portalId, other, number, key } = await paidBooking();
    const stranger = { key, token: (await signedIn(org, portalId, 'Stranger')).token };
    const elsewhere = { key: other.key, token: (await signedIn(org, other.portalId)).token };

    const answers = await Promise.all([
      asTraveller(stranger, 'GET', `/me/bookings/${number}/cancellation`),
      asTraveller(stranger, 'POST', `/me/bookings/${number}/cancellation`, { reason: 'Not mine' }),
      asTraveller(elsewhere, 'POST', `/me/bookings/${number}/cancellation`, { reason: 'Not mine' }),
      call(key, 'POST', `/me/bookings/${number}/cancellation`, { reason: 'No sign-in' }),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 401]);
  });
});

describe('the office deciding', () => {
  it('approves: cancels the booking with today’s refund share, and answers the request', async () => {
    const { client, id, ask, show, requests } = await paidBooking();

    await ask();

    const [request] = await requests();
    const cancelled = await client.cancellationRequests.approve({ id: request?.id ?? '' });

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelReason).toBe('Family matters');
    expect((await show()).body).toMatchObject({
      requestable: false,
      request: { status: 'approved' },
    });
    await expect(
      client.cancellationRequests.approve({ id: request?.id ?? '' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      client.cancellationRequests.decline({ id: request?.id ?? '', note: 'Late' }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await client.bookings.get({ id })).refundDue).toBe(cancelled.refundDue);
  });

  it('declines with a note: the booking stays, and the traveller may ask again', async () => {
    const { org, client, id, ask, show, requests } = await paidBooking();

    await ask();

    const [request] = await requests();

    await client.cancellationRequests.decline({
      id: request?.id ?? '',
      note: 'Inside the no-refund window',
    });

    expect((await show()).body).toMatchObject({
      request: { status: 'rejected', decisionNote: 'Inside the no-refund window' },
    });
    expect((await client.bookings.get({ id })).status).not.toBe('cancelled');
    expect((await ask('Asking again')).body).toMatchObject({ request: { status: 'pending' } });

    // Each step is on the booking's activity history, in core's timeline.
    const types = (await eventsOf(org))
      .filter((event) => event.entity_id === id)
      .map((event) => event.type);

    expect(types).toEqual(
      expect.arrayContaining([
        'tms.booking.cancellation_requested',
        'tms.booking.cancellation_declined',
      ]),
    );
  });

  it('lets one decision through when two staff act at once', async () => {
    const { client, ask, requests } = await paidBooking();

    await ask();

    const [request] = await requests();
    const requestId = request?.id ?? '';

    const results = await Promise.allSettled([
      client.cancellationRequests.approve({ id: requestId }),
      client.cancellationRequests.decline({ id: requestId, note: 'No' }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  it('answers a waiting request when staff cancel the booking directly', async () => {
    const { client, id, ask, requests } = await paidBooking();

    await ask();
    await client.bookings.cancel({ id, reason: 'Phoned in' });

    expect((await requests()).map((row) => row.status)).toEqual(['approved']);
  });
});
