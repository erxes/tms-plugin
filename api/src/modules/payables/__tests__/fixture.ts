import { randomUUID } from 'node:crypto';
import { daysFromNow } from '#/test/helpers.ts';
import { changeFor, fixture } from '../../suppliers/__tests__/commitment-fixture.ts';

export const terms = async (currency = 'USD', amount = 101) => {
  const f = await fixture();

  const planned = await f.client.supplierCommitments.create({
    ...f.input,
    agreedCurrency: currency,
    agreedAmount: amount,
  });

  const requested = await f.client.supplierCommitments.update(
    changeFor(planned, { action: 'request' }),
  );

  const confirmed = await f.client.supplierCommitments.update(
    changeFor(requested, { action: 'confirm', confirmedQuantity: f.input.quantity }),
  );

  return {
    ...f,
    confirmed,
    input: {
      id: randomUUID(),
      commitmentId: confirmed.id,
      expectedCommitmentVersion: confirmed.version,
      dueDate: daysFromNow(15),
      invoiceReference: 'Test invoice AP-01',
      ...(currency === 'MNT'
        ? {}
        : { exchangeRate: 0.285, rateFromCurrency: currency, rateToCurrency: 'MNT' }),
    },
  };
};

export const move = (row: { id: string; version: number }) => ({
  id: row.id,
  expectedVersion: row.version,
  requestId: randomUUID(),
});

export const payment = (id: string, amount: number, reference = 'Test transfer AP-1') => ({
  id: randomUUID(),
  payableId: id,
  paidOn: daysFromNow(0),
  amount,
  reference,
  method: 'bank_transfer' as const,
  exchangeRate: 0.31,
});
