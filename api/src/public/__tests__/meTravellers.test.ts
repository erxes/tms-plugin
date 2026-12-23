import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addCustomer } from '#/test/fake-core.ts';
import { coreInvoices, payInvoice } from '#/test/fake-payments.ts';
import { auditChangesOf, daysFromNow } from '#/test/helpers.ts';
import { signedIn, sites } from './access.ts';
import { text, tokens, usePortalApi } from './portal.ts';

// The signed-in traveller keeps who travels up to date: their own details and those of travellers
// on the booking only, never another customer's; private details are never read back. And the
// booking's payments and receipts, as core keeps them.

const { asTraveller, call } = usePortalApi();

const PASSPORT = 'E9876543';

const Rows = z.object({ travellers: z.array(z.object({ id: z.string(), whose: z.string() })) });

const Shown = z.object({
  travellers: z.array(
    z.object({
      firstName: z.string(),
      whose: z.string(),
      onFile: z.object({ documentNumber: z.boolean() }),
    }),
  ),
});

const Paid = z.array(z.object({ status: z.string(), method: z.string(), paidAt: z.string() }));

/** An answer that is a list: the test client keeps it as an object keyed by place. */
const listOf = (body: Record<string, unknown>) => Object.values(body);

/** A booking for the signed-in traveller, a companion on it only, and a companion of their own. */
const travelling = async () => {
  const site = await sites();
  const email = `${crypto.randomUUID()}@example.mn`;
  const traveller = addCustomer(site.org, { firstName: 'Saraa', primaryEmail: email });

  const me = {
    key: site.key,
    token: await tokens().customer(site.org, traveller.id, site.portalId),
  };

  const made = await asTraveller(me, 'POST', '/bookings', {
    departureId: site.departure.id,
    contactName: 'Saraa',
    contactEmail: email,
    passengers: [
      { firstName: 'Saraa', email },
      { firstName: 'Anu', lastName: 'Dorj', documentNumber: PASSPORT },
      { firstName: 'Bold', email: `${crypto.randomUUID()}@example.mn` },
    ],
  });

  const number = text(made.body.number);
  const list = (who = me) => asTraveller(who, 'GET', `/me/bookings/${number}/travellers`);

  const change = (passengerId: string, body: Record<string, unknown>, who = me) =>
    asTraveller(who, 'PATCH', `/me/bookings/${number}/travellers/${passengerId}`, body);

  const rows = async () => Rows.parse((await list()).body).travellers;

  return { ...site, me, number, id: text(made.body.id), list, change, rows };
};

describe('a traveller’s details', () => {
  it('lists who travels; private details only say they’re on file', async () => {
    const { list } = await travelling();
    const answer = await list();

    expect(answer.body).toMatchObject({ open: true });
    const { travellers } = Shown.parse(answer.body);

    expect(travellers.map((row) => [row.firstName, row.whose, row.onFile.documentNumber])).toEqual([
      ['Saraa', 'you', false],
      ['Anu', 'booking', true],
      ['Bold', 'other', false],
    ]);
    expect(JSON.stringify(answer.body)).not.toContain(PASSPORT);
  });

  it('changes a booking-only traveller’s and their own, never another customer’s, and audits no values', async () => {
    const { org, client, id, change, rows } = await travelling();
    const [mine, companion, other] = await rows();

    const renamed = await change(companion?.id ?? '', {
      firstName: 'Anujin',
      documentNumber: 'N1234567',
      nationality: 'MN',
    });

    const own = await change(mine?.id ?? '', {
      nationality: 'MN',
      specialRequirements: 'Vegetarian',
    });

    const ownName = await change(mine?.id ?? '', { firstName: 'Someone' });
    const theirs = await change(other?.id ?? '', { nationality: 'KZ' });

    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ firstName: 'Anujin', nationality: 'MN' });
    expect(own.body).toMatchObject({ nationality: 'MN', specialRequirements: 'Vegetarian' });
    expect([ownName.status, theirs.status]).toEqual([409, 409]);

    const staff = await client.bookings.get({ id });

    expect(staff.passengers.find((row) => row.firstName === 'Anujin')?.documentNumber).toBe(
      'N1234567',
    );

    const audit = await auditChangesOf(org, 'tms.booking.traveller_changed');

    // Which fields changed, never what to: no passport number reaches core's audit log.
    expect(audit).toHaveLength(2);
    expect(JSON.stringify(audit)).toContain('documentNumber');
    expect(JSON.stringify(audit)).not.toContain('N1234567');
  });

  it('refuses a birth date still to come and a document that expires before the trip', async () => {
    const { departure, change, rows } = await travelling();
    const companion = (await rows())[1]?.id ?? '';

    const born = await change(companion, { birthDate: daysFromNow(2) });
    const expired = await change(companion, { documentExpiry: '2020-01-01' });
    const lastDay = await change(companion, { documentExpiry: departure.startDate });

    expect([born.status, expired.status, lastDay.status]).toEqual([400, 400, 200]);
    expect(expired.body).toMatchObject({ message: 'This document expires before the trip starts' });
  });

  it('closes at the departure’s booking cut-off, and answers another traveller nothing', async () => {
    const { client, departure, org, portalId, key, number, change, list, rows } =
      await travelling();

    const [, companion] = await rows();
    const stranger = { key, token: (await signedIn(org, portalId, 'Stranger')).token };

    await client.departures.update({
      id: departure.id,
      bookingCutoff: new Date(Date.now() - 60_000),
    });

    expect((await list()).body).toMatchObject({ open: false });
    expect((await change(companion?.id ?? '', { nationality: 'MN' })).status).toBe(409);
    expect((await asTraveller(stranger, 'GET', `/me/bookings/${number}/travellers`)).status).toBe(
      404,
    );
  });
});

describe('a booking’s payments and receipts', () => {
  it('lists how and when it was paid, and the receipts core issued, to its traveller only', async () => {
    const { org, portalId, key, me, id, number } = await travelling();
    const stranger = { key, token: (await signedIn(org, portalId, 'Stranger')).token };

    await asTraveller(me, 'POST', `/me/bookings/${number}/payments`, {});
    payInvoice(org, coreInvoices(org).find((invoice) => invoice.referenceId === id)?.id ?? '');
    await asTraveller(me, 'POST', `/me/bookings/${number}/payments/refresh`);

    const paid = await asTraveller(me, 'GET', `/me/bookings/${number}/payments`);
    const receipts = await asTraveller(me, 'GET', `/me/bookings/${number}/receipts`);

    const [receipt] = z
      .array(z.object({ id: z.string(), billId: z.string() }))
      .parse(listOf(receipts.body));

    const printed = await asTraveller(
      me,
      'GET',
      `/me/bookings/${number}/receipts/${receipt?.id ?? ''}`,
    );

    expect(Paid.parse(listOf(paid.body)).map((row) => [row.status, row.method])).toEqual([
      ['paid', 'gateway'],
    ]);
    expect(receipt?.billId).toMatch(/^bill-/);
    expect(z.object({ html: z.string() }).parse(printed.body).html).toContain(receipt?.billId);

    const answers = await Promise.all([
      asTraveller(stranger, 'GET', `/me/bookings/${number}/payments`),
      asTraveller(stranger, 'GET', `/me/bookings/${number}/receipts`),
      asTraveller(stranger, 'GET', `/me/bookings/${number}/receipts/${receipt?.id ?? ''}`),
      call(key, 'GET', `/me/bookings/${number}/receipts`),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 401]);
  });
});
