import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { bookings, payments } from '#/db/schema/bookings.ts';
import { supplierPayables, supplierPayablePayments } from '#/db/schema/payables.ts';
import { auditEntriesOf, clientAs, daysFromNow, newOrg, people } from '#/test/helpers.ts';
import { changeFor } from '../../suppliers/__tests__/commitment-fixture.ts';

import { move, payment, terms } from './fixture.ts';

it.each([
  { currency: 'USD', convertedAmount: 29 },
  { currency: 'JPY', convertedAmount: 2879 },
])(
  'creates one $currency payable on concurrent retries with an explicit fixed rate',
  async ({ currency, convertedAmount }) => {
    const { client, org, departure, supplier, input, confirmed } = await terms(currency);
    const { exchangeRate, ...withoutRate } = input;

    await expect(client.supplierPayables.create(withoutRate)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      client.supplierPayables.create({ ...input, rateFromCurrency: 'MNT' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.supplierPayables.create({ ...input, exchangeRate: 0 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const [a, b] = await Promise.all([
      client.supplierPayables.create(input),
      client.supplierPayables.create({ ...input, id: randomUUID() }),
    ]);

    expect(a).toEqual(b);
    expect(a).toMatchObject({
      commitmentId: confirmed.id,
      departureId: departure.id,
      supplierId: supplier.id,
      state: 'draft',
      amount: 101,
      currency,
      tourCurrency: 'MNT',
      exchangeRate,
      convertedAmount,
      paidAmount: 0,
      remainingAmount: 101,
    });
    expect(await client.supplierPayables.list({ departureId: departure.id })).toHaveLength(1);
    expect(await auditEntriesOf(org, 'tms.supplier_payable.created')).toHaveLength(1);
    await expect(
      client.supplierPayables.create({ ...input, dueDate: daysFromNow(16) }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  },
);

it('requires approval, stops payments under dispute, records partial and full settlement, and dedupes references', async () => {
  const { client, org, input, departure } = await terms();
  const draft = await client.supplierPayables.create(input);
  const firstPayment = payment(draft.id, 25);
  await expect(client.supplierPayables.recordPayment(firstPayment)).rejects.toMatchObject({
    code: 'CONFLICT',
  });

  const approval = move(draft);
  const approved = await client.supplierPayables.approve(approval);
  expect(await client.supplierPayables.approve(approval)).toEqual(approved);

  const disputed = await client.supplierPayables.dispute({
    ...move(approved),
    reason: 'Test discrepancy',
  });

  expect(disputed.state).toBe('disputed');
  await expect(client.supplierPayables.recordPayment(firstPayment)).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  await client.supplierPayables.release({
    ...move(disputed),
    reason: 'Test verification complete',
  });

  const { exchangeRate, ...withoutRate } = firstPayment;
  await expect(client.supplierPayables.recordPayment(withoutRate)).rejects.toMatchObject({
    code: 'BAD_REQUEST',
  });

  const [paid, repeated] = await Promise.all([
    client.supplierPayables.recordPayment(firstPayment),
    client.supplierPayables.recordPayment({
      ...firstPayment,
      id: randomUUID(),
      reference: firstPayment.reference.toLowerCase(),
    }),
  ]);

  expect(paid).toEqual(repeated);
  expect(paid).toMatchObject({ amount: 25, exchangeRate, convertedAmount: 8 });
  const [partial] = await client.supplierPayables.list({ departureId: departure.id });
  expect(partial).toMatchObject({
    exchangeRate: 0.285,
    convertedAmount: 29,
    paidAmount: 25,
    status: 'partially_paid',
    remainingAmount: 76,
    convertedRemaining: 22,
  });
  await expect(
    client.supplierPayables.cancel({
      ...move(partial ?? draft),
      reason: 'Already settled in part',
    }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(
    withOrg(org, (tx) =>
      tx
        .update(supplierPayables)
        .set({ state: 'cancelled' })
        .where(eq(supplierPayables.id, draft.id)),
    ),
  ).rejects.toMatchObject({
    cause: { message: 'An already paid supplier obligation cannot be cancelled' },
  });
  await expect(
    client.supplierPayables.recordPayment({ ...firstPayment, id: randomUUID(), amount: 26 }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await client.supplierPayables.recordPayment({
    ...payment(draft.id, 76, 'Test receipt AP-2'),
    method: 'cash',
  });
  expect(await client.supplierPayables.recordPayment(firstPayment)).toEqual(paid);
  expect(await client.supplierPayables.listPayments({ id: draft.id })).toHaveLength(2);
  expect(await client.supplierPayables.list({ departureId: departure.id })).toMatchObject([
    { paidAmount: 101, remainingAmount: 0, convertedRemaining: 0, status: 'paid' },
  ]);
  expect(await auditEntriesOf(org, 'tms.supplier_payable.approved')).toHaveLength(1);
  expect(await auditEntriesOf(org, 'tms.supplier_payable.paid')).toHaveLength(2);
  await expect(
    withOrg(org, (tx) =>
      tx
        .update(supplierPayablePayments)
        .set({ amount: 1 })
        .where(eq(supplierPayablePayments.id, paid.id)),
    ),
  ).rejects.toMatchObject({ cause: { message: 'Supplier payments are append-only' } });
});

it('serializes competing payments so different references cannot overpay the balance', async () => {
  const { client, input, departure } = await terms();
  const draft = await client.supplierPayables.create(input);
  await client.supplierPayables.approve(move(draft));

  const paid = await Promise.allSettled([
    client.supplierPayables.recordPayment(payment(draft.id, 75)),
    client.supplierPayables.recordPayment(payment(draft.id, 75, 'Other test transfer')),
  ]);

  expect(paid.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  expect(paid.filter(({ status }) => status === 'rejected')).toMatchObject([
    { reason: { code: 'CONFLICT' } },
  ]);
  expect(await client.supplierPayables.list({ departureId: departure.id })).toMatchObject([
    { paidAmount: 75, remainingAmount: 26 },
  ]);
});

it('blocks stale approval, keeps cancelled history, and can replace an unpaid draft safely', async () => {
  const { client, input, confirmed, departure } = await terms('MNT', 90);
  const draft = await client.supplierPayables.create(input);
  expect(draft.exchangeRate).toBe(1);

  const changed = await client.supplierCommitments.update(
    changeFor(confirmed, { action: 'edit', fields: { notes: 'Review updated' } }),
  );

  await expect(client.supplierPayables.approve(move(draft))).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  const cancel = { ...move(draft), reason: 'Supplier terms changed' };
  const cancelled = await client.supplierPayables.cancel(cancel);
  expect(cancelled).toMatchObject({
    status: 'cancelled',
    amount: 90,
    remainingAmount: 0,
    convertedRemaining: 0,
  });
  expect(await client.supplierPayables.cancel(cancel)).toEqual(cancelled);

  const replacement = await client.supplierPayables.create({
    ...input,
    id: randomUUID(),
    expectedCommitmentVersion: changed.version,
  });

  expect(replacement.id).not.toBe(draft.id);
  expect((await client.supplierPayables.create(input)).state).toBe('cancelled');
  expect(await client.supplierPayables.list({ departureId: departure.id })).toHaveLength(2);
});

it('separates confirmed sales, issued invoices, collections, refunds, costs and supplier liabilities', async () => {
  const { client, org, input, departure } = await terms();

  const booking = await client.bookings.create({
    departureId: departure.id,
    passengers: people(1),
  });

  await client.bookings.confirm({ id: booking.id });
  await withOrg(org, async (tx) => {
    await tx.insert(payments).values([
      {
        orgId: org,
        bookingId: booking.id,
        invoiceId: randomUUID(),
        amount: 3000,
        createdBy: 'test',
        status: 'pending',
      },
      {
        orgId: org,
        bookingId: booking.id,
        invoiceId: randomUUID(),
        amount: 7000,
        createdBy: 'test',
        status: 'refunded',
        paidAmount: 7000,
        refundedAmount: 1500,
      },
      {
        orgId: org,
        bookingId: booking.id,
        invoiceId: randomUUID(),
        amount: 3000,
        createdBy: 'test',
        status: 'expired',
      },
    ]);
    await tx
      .update(bookings)
      .set({ paidAmount: 7000, refundedAmount: 1500 })
      .where(eq(bookings.id, booking.id));
  });

  const cost = await client.costs.addPlanned({
    departureId: departure.id,
    description: 'Same supplier cost',
    quantity: 1,
    unitCost: 101,
    currency: 'USD',
    exchangeRate: 0.285,
  });

  await client.operations.markReady({ id: departure.id });
  await client.departures.start({ id: departure.id });
  await client.costs.recordActual({
    id: cost.id,
    actualQuantity: 1,
    actualUnitCost: 101,
    exchangeRate: 0.3,
  });
  const scope = { departureId: departure.id };
  const draft = await client.supplierPayables.create(input);
  expect(await client.reports.departureProfitability(scope)).toMatchObject({
    outstandingPayables: 0,
  });
  await client.supplierPayables.approve(move(draft));
  await client.supplierPayables.recordPayment(payment(draft.id, 25));
  const report = await client.reports.departureProfitability(scope);
  expect(report).toMatchObject({
    revenue: booking.totalAmount,
    invoiced: 10_000,
    cashReceived: 7000,
    cashRefunded: 1500,
    paid: 5500,
    plannedCost: 29,
    actualCost: 30,
    costVariance: 1,
    outstandingPayables: 22,
    plannedMargin: booking.totalAmount - 29,
    actualMargin: booking.totalAmount - 30,
  });
  expect(
    await client.reports.profitability({ from: departure.startDate, to: departure.startDate }),
  ).toEqual([report]);
});

it('keeps the supplier amounts and write actions behind finance permissions and tenant scope', async () => {
  const { client, org, input, departure } = await terms();
  const draft = await client.supplierPayables.create(input);
  await client.supplierPayables.approve(move(draft));
  const scope = { departureId: departure.id };
  const list = clientAs(org, [PERMISSIONS.costView, PERMISSIONS.supplierContract]);
  const costOnly = clientAs(org, [PERMISSIONS.costView]);
  const tour = clientAs(org, [PERMISSIONS.view]);
  const other = clientAs(newOrg());

  expect(await list.supplierPayables.list(scope)).toHaveLength(1);
  expect(await costOnly.reports.departureProfitability(scope)).toMatchObject({
    outstandingPayables: null,
  });
  await expect(costOnly.supplierPayables.list(scope)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(tour.reports.departureProfitability(scope)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(tour.supplierPayables.listPayments({ id: draft.id })).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(list.supplierPayables.approve(move(draft))).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(list.supplierPayables.create(input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(list.supplierPayables.recordPayment(payment(draft.id, 1))).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(other.supplierPayables.recordPayment(payment(draft.id, 1))).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(other.reports.departureProfitability(scope)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(await other.supplierPayables.list(scope)).toEqual([]);
});
