import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { cancellationRequests } from '#/db/schema/requests.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  newOrg,
  openDeparture,
  people,
  where,
} from '#/test/helpers.ts';
import { enquiryFor, pricedDraft } from '#/test/sales.ts';

const NOTHING = {
  overduePayments: 0,
  cancellationRequests: 0,
  quotedEnquiries: 0,
  soldOut: 0,
  fewSeats: 0,
};

/** A confirmed booking of `count` people on the departure. */
const confirmed = async (client: Client, departureId: string, count: number) => {
  const booking = await client.bookings.create({ departureId, passengers: people(count) });

  return client.bookings.confirm({ id: booking.id });
};

const numbersOf = async (client: Client, filter: string) =>
  (await client.bookings.list({ filter })).items.map((row) => row.number);

describe('what needs attention', () => {
  it('counts overdue bookings, open cancellation requests, quoted enquiries and departures low on seats', async () => {
    const org = newOrg();
    const client = clientAs(org);

    // Two seats left of five, and a full one; both leave within 30 days.
    const { departure } = await openDeparture(client, 5, 10);
    const behind = await confirmed(client, departure.id, 3);
    const full = await openDeparture(client, 2, 20);

    await confirmed(client, full.departure.id, 2);

    // Leaves after the 30 days: not counted even when full.
    const later = await openDeparture(client, 1, 45);

    await confirmed(client, later.departure.id, 1);

    await client.bookings.setSchedule({
      id: behind.id,
      rows: [
        { kind: 'deposit', dueDate: daysFromNow(-2), amount: 1_000_000 },
        { kind: 'balance', dueDate: departure.startDate, amount: 2_000_000 },
      ],
    });

    // A pending booking keeps no seats, so the first departure still has two free.
    const asking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await withOrg(org, (tx) =>
      tx.insert(cancellationRequests).values({
        orgId: org,
        bookingId: asking.id,
        customerId: 'customer-1',
        estimatedRefundPercent: 100,
        estimatedRefund: 0,
      }),
    );

    const enquiry = await enquiryFor(client);
    const { draft } = await pricedDraft(client, enquiry.id);

    await client.quotations.issue({ id: draft.id });

    await expect(client.reports.attention({})).resolves.toEqual({
      overduePayments: 1,
      cancellationRequests: 1,
      quotedEnquiries: 1,
      soldOut: 1,
      fewSeats: 1,
    });

    // Each figure is what its list shows.
    expect(await numbersOf(client, where('subject.overdue', 0, 'gt'))).toEqual([behind.number]);
    expect(await numbersOf(client, where('subject.cancellationRequested', true))).toEqual([
      asking.number,
    ]);
    expect(
      (await client.enquiries.list({ filter: where('subject.status', 'quoted') })).items,
    ).toEqual([expect.objectContaining({ id: enquiry.id })]);

    await client.bookings.cancel({ id: behind.id, reason: 'Changed plans' });

    await expect(client.reports.attention({})).resolves.toMatchObject({ overduePayments: 0 });
    expect(await numbersOf(client, where('subject.overdue', 0, 'gt'))).toEqual([]);

    await expect(clientAs(newOrg()).reports.attention({})).resolves.toEqual(NOTHING);
  });

  it('hides the figures of lists the member may not see, and refuses a member without Tours', async () => {
    const org = newOrg();
    const { departure } = await openDeparture(clientAs(org), 2, 5);

    await confirmed(clientAs(org), departure.id, 2);

    await expect(clientAs(org, [PERMISSIONS.view]).reports.attention({})).resolves.toEqual({
      ...NOTHING,
      overduePayments: null,
      cancellationRequests: null,
      quotedEnquiries: null,
      soldOut: 1,
    });
    await expect(clientAs(org, []).reports.attention({})).rejects.toMatchObject({ status: 403 });
  });
});
