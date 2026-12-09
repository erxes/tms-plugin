import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { REMIND_JOB } from '#/core.ts';
import { runCronJob, runQueuedJobs, serveApi } from '#/test/core-http.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { addMember, sentNotifications, sentToCustomers } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${daysFromNow(0)}T12:00:00Z`));
});

afterEach(() => {
  vi.useRealTimers();
});

const sent = (org: string, kind: string) =>
  sentNotifications(org).filter((notification) => notification.kind === kind);

const told = (org: string, kind: string) =>
  sentToCustomers(org).filter((message) => message.kind === kind);

/** A confirmed booking of two adults at MNT 10,000.00 each, made by staff, `startInDays` ahead. */
const confirmedBooking = async (org: string, language?: 'en' | 'mn', startInDays = 30) => {
  addMember(org, `owner-${org}`, 'owner');

  const client = clientAs(org);

  if (language) await client.settings.update({ contentLanguage: language });

  const { departure } = await openDeparture(client, 10, startInDays);
  const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: 'saraa@example.com' });

  const booking = await client.bookings.create({
    departureId: departure.id,
    customerId: customer.id,
    passengers: people(2),
  });

  await client.bookings.confirm({ id: booking.id });
  await runQueuedJobs(org);

  return { client, departure, customer, booking };
};

const ENGLISH_DAY = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}\b/;
const MONGOLIAN_DAY = /\b\d{1,2}-р сарын \d{1,2}\b/;

describe('notification language', () => {
  it('writes in Mongolian when the organisation has not chosen, with the data unchanged', async () => {
    const org = newOrg();
    const { departure, customer, booking } = await confirmedBooking(org);
    const [created] = sent(org, 'tms.booking.created');

    expect(created?.title).toBe(`Шинэ захиалга ${booking.number}`);
    expect(created?.body).toContain(`Gobi in three days · ${departure.code} · `);
    expect(created?.body).toMatch(MONGOLIAN_DAY);
    expect(created?.body).toMatch(/₮\s20,000\.00 · ажилтан бүртгэсэн$/);
    expect(told(org, 'tms.booking.confirmed')).toEqual([
      expect.objectContaining({
        customerIds: [customer.id],
        title: `Таны ${booking.number} захиалга баталгаажлаа`,
      }),
    ]);
  });

  it('writes to the team and to travellers in English once the organisation writes in English', async () => {
    const org = newOrg();
    const { departure, customer, booking } = await confirmedBooking(org, 'en');
    const [created] = sent(org, 'tms.booking.created');

    expect(created?.title).toBe(`New booking ${booking.number}`);
    expect(created?.body).toContain(`Gobi in three days · ${departure.code} · `);
    expect(created?.body).toMatch(ENGLISH_DAY);
    expect(created?.body).toMatch(/MNT\s20,000\.00 · by staff$/);
    expect(told(org, 'tms.booking.confirmed')).toEqual([
      expect.objectContaining({
        customerIds: [customer.id],
        title: `Your booking ${booking.number} is confirmed`,
      }),
    ]);
  });

  it('reminds of a balance in the organisation’s language, with its amount and due day', async () => {
    for (const [language, words, day] of [
      ['en', 'left to pay by', ENGLISH_DAY],
      ['mn', 'төлөх, эцсийн хугацаа', MONGOLIAN_DAY],
    ] as const) {
      const org = newOrg();
      const { booking } = await confirmedBooking(org, language, 10);

      await runCronJob(org, REMIND_JOB);
      await runQueuedJobs(org);

      const [reminder] = told(org, 'tms.booking.balance_due');

      expect(reminder?.title).toContain(booking.number);
      expect(reminder?.body).toMatch(new RegExp(`^(MNT|₮)\\s20,000\\.00 ${words} `));
      expect(reminder?.body).toMatch(day);
    }
  });

  it('keeps what was sent, and sends nothing again, when the language changes', async () => {
    const org = newOrg();
    const { client, booking } = await confirmedBooking(org);

    await client.settings.update({ contentLanguage: 'en' });
    await runQueuedJobs(org, true);

    expect(sent(org, 'tms.booking.created').map(({ title }) => title)).toEqual([
      `Шинэ захиалга ${booking.number}`,
    ]);
    expect(told(org, 'tms.booking.confirmed').map(({ title }) => title)).toEqual([
      `Таны ${booking.number} захиалга баталгаажлаа`,
    ]);
  });

  it('tells about a cancellation in each language, with the reason as written', async () => {
    for (const [language, team, traveller] of [
      ['en', 'Booking {n} cancelled', 'Your booking {n} is cancelled'],
      ['mn', 'Захиалга {n} цуцлагдсан', 'Таны {n} захиалга цуцлагдлаа'],
    ] as const) {
      const org = newOrg();
      const { client, booking } = await confirmedBooking(org, language);

      await client.bookings.cancel({ id: booking.id, reason: 'Visa refused' });
      await runQueuedJobs(org);

      const [staff] = sent(org, 'tms.booking.cancelled');

      expect(staff?.title).toBe(team.replace('{n}', booking.number));
      expect(staff?.body).toMatch(/ · Visa refused$/);
      expect(told(org, 'tms.booking.cancelled').map(({ title }) => title)).toEqual([
        traveller.replace('{n}', booking.number),
      ]);
    }
  });
});
