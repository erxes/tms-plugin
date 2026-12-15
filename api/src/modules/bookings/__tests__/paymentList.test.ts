import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, newOrg, where } from '#/test/helpers.ts';
import { paidBooking } from './refundFixture.ts';

describe("the organisation's payments", () => {
  it('lists every booking’s invoices newest first with what was paid and refunded, by status or searched', async () => {
    const { org, staff, booking, payment, second, input } = await paidBooking(
      60,
      [100_000, 40_000],
      false,
    );

    const asked = await staff.payments.request({ bookingId: booking.id, amount: 10_000 });

    await staff.bookings.cancel({ id: booking.id, reason: 'Changed plans' });
    await staff.payments.refund({ ...input, cancellation: true });

    const all = await staff.payments.listAll({});

    expect(all.items.map((row) => [row.id, row.status, row.paidAmount])).toEqual([
      [asked.id, 'pending', 0],
      [second?.id, 'paid', 40_000],
      [payment.id, 'refunded', 100_000],
    ]);
    expect(all.items[2]).toMatchObject({
      bookingId: booking.id,
      bookingNumber: booking.number,
      currency: booking.currency,
      customerName: 'Synthetic traveller',
      refundStatus: 'succeeded',
    });
    expect(all.items[2]?.refundedAmount).toBeGreaterThan(0);
    expect(all.items[0]?.refundStatus).toBeNull();
    await expect(staff.payments.get({ id: payment.id })).resolves.toEqual(all.items[2]);
    await expect(clientAs(newOrg()).payments.get({ id: payment.id })).rejects.toMatchObject({
      status: 404,
    });

    expect(
      (await staff.payments.listAll({ filter: where('subject.status', 'pending') })).items,
    ).toEqual([expect.objectContaining({ id: asked.id })]);
    expect((await staff.payments.listAll({ search: booking.number })).items).toHaveLength(3);
    expect((await staff.payments.listAll({ search: 'nobody' })).items).toEqual([]);
    expect(
      (await staff.payments.listAll({ sort: { by: 'paidAmount', direction: 'desc' } })).items.map(
        (row) => row.id,
      ),
    ).toEqual([payment.id, second?.id, asked.id]);

    const first = await staff.payments.listAll({ limit: 2 });
    const next = await staff.payments.listAll({ limit: 2, cursor: first.nextCursor ?? '' });

    expect([...first.items, ...next.items].map((row) => row.id)).toEqual([
      asked.id,
      second?.id,
      payment.id,
    ]);
    expect(next.nextCursor).toBeNull();

    await expect(clientAs(newOrg()).payments.listAll({})).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(clientAs(org, [PERMISSIONS.view]).payments.listAll({})).rejects.toMatchObject({
      status: 403,
    });
  });
});
