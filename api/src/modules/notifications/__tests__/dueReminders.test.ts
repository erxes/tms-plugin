import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { REMIND_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { runCronJob, runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { addMember, sentToCustomers } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

/** Noon `days` from today. */
const on = (days: number) => vi.setSystemTime(new Date(`${daysFromNow(days)}T12:00:00Z`));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  on(0);
});

afterEach(() => {
  vi.useRealTimers();
});

const remind = async (org: string) => {
  await runCronJob(org, REMIND_JOB);
  await runQueuedJobs(org);

  return sentToCustomers(org)
    .filter((message) => message.kind === 'tms.booking.balance_due')
    .map((message) => message.body);
};

describe('payment reminders', () => {
  it('reminds of each payment as it nears, and once more when it is late', async () => {
    const org = newOrg();
    const client = clientAs(org);

    addMember(org, `owner-${org}`, 'owner');
    await client.settings.update({
      paymentTerms: { depositKind: 'percent', deposit: 20, balanceDaysBefore: 10, installments: 1 },
    });

    const { departure } = await openDeparture(client, 10, 40);

    const booking = await client.bookings.create({
      departureId: departure.id,
      customerId: addCustomer(org, { firstName: 'Saraa' }).id,
      passengers: people(1),
    });

    // The deposit is paid: rows of 200,000 today, 400,000 in 15 days and 400,000 in 30.
    await withOrg(org, (tx) =>
      tx.update(bookings).set({ paidAmount: 200_000 }).where(eq(bookings.id, booking.id)),
    );
    await client.bookings.confirm({ id: booking.id });

    expect(await remind(org)).toEqual([]);

    on(2);

    const near = await remind(org);

    expect(near).toEqual([expect.stringContaining('төлөх, эцсийн хугацаа')]);
    expect(await remind(org)).toEqual(near);

    on(17);

    const late = await remind(org);

    expect(late).toHaveLength(3);
    expect(late.slice(1)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('хугацаа хэтэрсэн'),
        expect.stringContaining('төлөх, эцсийн хугацаа'),
      ]),
    );
    expect(await remind(org)).toEqual(late);
  });
});

describe('payment reminders before a booking is confirmed', () => {
  it('reminds an unconfirmed booking of its late deposit, as the unpaid-cancel job may cancel it', async () => {
    const org = newOrg();
    const client = clientAs(org);

    addMember(org, `owner-${org}`, 'owner');
    await client.settings.update({
      paymentTerms: { depositKind: 'percent', deposit: 20, balanceDaysBefore: 10, installments: 0 },
    });

    const { departure } = await openDeparture(client, 10, 40);

    await client.bookings.create({
      departureId: departure.id,
      customerId: addCustomer(org, { firstName: 'Bold' }).id,
      passengers: people(1),
    });

    on(3);

    expect(await remind(org)).toEqual([expect.stringContaining('хугацаа хэтэрсэн')]);
  });
});
