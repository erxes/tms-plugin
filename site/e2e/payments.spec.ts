import { expect, test } from '@playwright/test';
import { seeded, tourOf } from './helpers.ts';
import { TEST_GATEWAY } from './stack.ts';
import { office, openDate } from './staff.ts';

// Core keeps each organisation's payment accounts and invoices to itself: the isolated stack runs
// core as a runtime role without BYPASSRLS, as production does.

test('payment accounts and invoices stay with their organisation', async () => {
  const { gobi, steppe } = seeded();
  const [mine, theirs] = await Promise.all([office(gobi), office(steppe)]);
  const gobiGateways = (await mine.core.payments.gateways()).data;
  const steppeGateways = (await theirs.core.payments.gateways()).data;
  const gateway = gobiGateways.find((one) => one.name === TEST_GATEWAY);

  expect(gateway).toBeDefined();
  expect(steppeGateways.map((one) => one.id)).not.toContain(gateway?.id);

  const date = await openDate(mine, tourOf(gobi, 'lake').id, 4);

  const booking = await mine.tms.bookings.create({
    departureId: date.id,
    contactName: 'Office Synthetic',
    contactEmail: 'office@example.test',
    passengers: [{ firstName: 'Office' }],
  });

  const invoice = await mine.tms.payments.request({ bookingId: booking.id });

  // Steppe's office can't read, pay or route through Gobi's invoice and account, or its booking.
  await expect(theirs.core.payments.getInvoice({ id: invoice.invoiceId })).rejects.toMatchObject({
    status: 404,
  });
  await expect(theirs.core.payments.payTestInvoice({ id: invoice.invoiceId })).rejects.toThrow();
  await expect(
    theirs.tms.settings.setPayments({
      gatewayIds: [gateway?.id ?? ''],
      ebarimtId: null,
      bankTransfer: null,
    }),
  ).rejects.toThrow();
  await expect(theirs.tms.bookings.get({ id: booking.id })).rejects.toMatchObject({ status: 404 });

  const after = await mine.core.payments.getInvoice({ id: invoice.invoiceId });

  expect(after.status).toBe('pending');
});
