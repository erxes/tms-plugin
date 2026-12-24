import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { CANCEL_OVERDUE_JOB, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { bookings } from '#/db/schema/bookings.ts';
import { addDays } from '#/lib/days.ts';
import { runCronJob, serveApi } from '#/test/core-http.ts';
import { clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

serveApi();

type Client = ReturnType<typeof clientAs>;

const terms = (
  deposit: number,
  balanceDaysBefore: number,
  installments = 0,
  depositKind: 'percent' | 'per_passenger' = 'percent',
) => ({ depositKind, deposit, balanceDaysBefore, installments });

const scheduleOf = async (client: Client, id: string) =>
  (await client.bookings.get({ id })).schedule;

const paid = (org: string, id: string, amount: number) =>
  withOrg(org, (tx) => tx.update(bookings).set({ paidAmount: amount }).where(eq(bookings.id, id)));

/** Passengers at 1,000,000 each on a departure `startInDays` away; `bookedOn` needs a deposit. */
const booked = async (client: Client, startInDays = 30, passengers = 1) => {
  const { tour, departure } = await openDeparture(client, 10, startInDays);

  const booking = await client.bookings.create({
    departureId: departure.id,
    passengers: people(passengers),
  });

  const schedule = await scheduleOf(client, booking.id);

  return { tour, departure, booking, schedule, bookedOn: schedule[0]?.dueDate ?? '' };
};

describe('payment schedules', () => {
  it("takes a channel's terms over its tour's, and a tour's over the organisation's", async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ paymentTerms: terms(10, 7) });

    const { tour, departure, schedule } = await booked(client);

    expect(schedule.map(({ kind, amount }) => [kind, amount])).toEqual([
      ['deposit', 100_000],
      ['balance', 900_000],
    ]);
    expect(schedule[1]?.dueDate).toBe(addDays(departure.startDate, -7));

    await client.tours.update({ id: tour.id, paymentTerms: terms(200_000, 7, 0, 'per_passenger') });

    const byTour = await client.bookings.create({
      departureId: departure.id,
      passengers: people(2),
    });

    expect((await scheduleOf(client, byTour.id)).map(({ amount }) => amount)).toEqual([
      400_000, 1_600_000,
    ]);

    const channel = await client.channels.create({ name: 'Partner desk', kind: 'agent' });

    await client.listings.save({ channelId: channel.id, tourId: tour.id, allocation: 5 });
    await client.channels.update({ id: channel.id, paymentTerms: terms(50, 7) });

    const byChannel = await client.bookings.create({
      departureId: departure.id,
      channelId: channel.id,
      passengers: people(1),
    });

    expect((await scheduleOf(client, byChannel.id)).map(({ amount }) => amount)).toEqual([
      500_000, 500_000,
    ]);
  });

  it('spreads installments evenly between the deposit and the balance', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ paymentTerms: terms(20, 10, 2) });

    const { departure, schedule, bookedOn } = await booked(client, 40);

    expect(schedule).toEqual([
      expect.objectContaining({ kind: 'deposit', label: 'Deposit', amount: 200_000 }),
      expect.objectContaining({ label: 'Installment 1', dueDate: addDays(bookedOn, 10) }),
      expect.objectContaining({ label: 'Installment 2', dueDate: addDays(bookedOn, 20) }),
      expect.objectContaining({
        label: 'Balance',
        dueDate: addDays(departure.startDate, -10),
        amount: 266_668,
        currency: 'MNT',
        status: 'due',
      }),
    ]);
    expect(schedule.reduce((sum, row) => sum + row.amount, 0)).toBe(1_000_000);
    expect(schedule[1]?.amount).toBe(266_666);
  });

  it('asks for all of it at once when booked inside the balance window', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ paymentTerms: terms(20, 10, 2) });

    const { schedule } = await booked(client, 5);

    expect(schedule).toEqual([
      expect.objectContaining({ kind: 'balance', amount: 1_000_000, status: 'due' }),
    ]);
  });

  it('plans again when the total changes, keeping what is paid', async () => {
    const org = newOrg();
    const client = clientAs(org);

    await client.settings.update({ paymentTerms: terms(30, 10) });

    const { booking, schedule } = await booked(client, 30, 2);

    expect(schedule.map(({ amount }) => amount)).toEqual([600_000, 1_400_000]);

    await paid(org, booking.id, 600_000);

    const { passengers } = await client.bookings.get({ id: booking.id });

    await client.passengers.remove({ id: passengers[0]?.id ?? '' });

    expect(await scheduleOf(client, booking.id)).toEqual([
      expect.objectContaining({ kind: 'deposit', amount: 600_000, paidAmount: 600_000 }),
      expect.objectContaining({ kind: 'balance', amount: 400_000, paidAmount: 0, status: 'due' }),
    ]);

    await paid(org, booking.id, 700_000);

    expect(await scheduleOf(client, booking.id)).toEqual([
      expect.objectContaining({ status: 'paid' }),
      expect.objectContaining({ paidAmount: 100_000, status: 'due' }),
    ]);
  });

  it('lets payment staff edit a schedule that adds up to the total, by the departure', async () => {
    const org = newOrg();
    const client = clientAs(org);

    await client.settings.update({ paymentTerms: terms(10, 7) });

    const { booking, departure, bookedOn } = await booked(client);

    const set = (
      rows: { kind: 'deposit' | 'installment' | 'balance'; dueDate: string; amount: number }[],
    ) => client.bookings.setSchedule({ id: booking.id, rows });

    await expect(
      set([
        { kind: 'deposit', dueDate: bookedOn, amount: 100_000 },
        { kind: 'balance', dueDate: addDays(bookedOn, 5), amount: 800_000 },
      ]),
    ).rejects.toThrow('The payments add up to 900000, not the booking total 1000000');

    await expect(
      set([
        { kind: 'deposit', dueDate: addDays(bookedOn, 5), amount: 100_000 },
        { kind: 'balance', dueDate: bookedOn, amount: 900_000 },
      ]),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      set([{ kind: 'balance', dueDate: addDays(departure.startDate, 1), amount: 1_000_000 }]),
    ).rejects.toThrow('Every payment falls due by the departure');

    await expect(
      clientAs(org, [
        PERMISSIONS.view,
        PERMISSIONS.bookingView,
        PERMISSIONS.bookingManage,
      ]).bookings.setSchedule({
        id: booking.id,
        rows: [{ kind: 'balance', dueDate: bookedOn, amount: 1_000_000 }],
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      set([
        { kind: 'deposit', dueDate: addDays(bookedOn, -3), amount: 250_000 },
        { kind: 'installment', dueDate: addDays(bookedOn, 3), amount: 250_000 },
        { kind: 'balance', dueDate: addDays(bookedOn, 9), amount: 500_000 },
      ]),
    ).resolves.toEqual([
      expect.objectContaining({ label: 'Deposit', status: 'overdue' }),
      expect.objectContaining({ label: 'Installment 1', status: 'due' }),
      expect.objectContaining({ label: 'Balance', amount: 500_000 }),
    ]);

    const [listed] = (await client.bookings.list({ departureId: departure.id })).items;

    expect(listed?.overdue).toBe(250_000);
  });

  it('asks for nothing more once the booking is cancelled', async () => {
    const client = clientAs(newOrg());

    await client.settings.update({ paymentTerms: terms(30, 7) });

    const { booking } = await booked(client);
    const [deposit] = (await client.bookings.get({ id: booking.id })).schedule;

    await client.payments.record({ bookingId: booking.id, amount: deposit?.amount ?? 0 });
    await client.bookings.cancel({ id: booking.id, reason: 'Changed plans' });

    const { schedule } = await client.bookings.get({ id: booking.id });

    expect(schedule.map(({ kind, status }) => [kind, status])).toEqual([
      ['deposit', 'paid'],
      ['balance', 'cancelled'],
    ]);
  });

  it('cancels a booking left unpaid past the grace days, only when that is turned on', async () => {
    const org = newOrg();
    const client = clientAs(org);

    await client.settings.update({ paymentTerms: terms(10, 7) });

    const { booking, bookedOn } = await booked(client);
    const { booking: settled } = await booked(client);

    const late = [
      { kind: 'deposit' as const, dueDate: addDays(bookedOn, -5), amount: 300_000 },
      { kind: 'balance' as const, dueDate: addDays(bookedOn, 9), amount: 700_000 },
    ];

    await client.bookings.setSchedule({ id: booking.id, rows: late });
    await client.bookings.setSchedule({ id: settled.id, rows: late });
    await paid(org, settled.id, 300_000);

    await runCronJob(org, CANCEL_OVERDUE_JOB);

    expect((await client.bookings.get({ id: booking.id })).status).toBe(booking.status);

    await client.settings.update({ cancelUnpaidAfterDays: 6 });
    await runCronJob(org, CANCEL_OVERDUE_JOB);

    expect((await client.bookings.get({ id: booking.id })).status).toBe(booking.status);

    await client.settings.update({ cancelUnpaidAfterDays: 3 });
    await runCronJob(org, CANCEL_OVERDUE_JOB);

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      status: 'cancelled',
      cancelReason: 'Not paid 3 days after it fell due',
    });
    expect((await client.bookings.get({ id: settled.id })).status).toBe(settled.status);
  });
});
