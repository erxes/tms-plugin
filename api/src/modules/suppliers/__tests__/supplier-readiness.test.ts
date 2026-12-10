import { randomUUID } from 'node:crypto';
import { expect, it } from 'vite-plus/test';
import { daysFromNow } from '#/test/helpers.ts';
import { english } from '../../shared.ts';
import { changeFor, fixture } from './commitment-fixture.ts';

it('warns about recorded overlapping service capacity, allows adjacent windows and tracks cancellation', async () => {
  const { client, input, tour, departure, supplier } = await fixture();

  const second = await client.departures.create({
    tourId: tour.id,
    startDate: departure.startDate,
    capacity: 5,
  });

  const third = await client.departures.create({
    tourId: tour.id,
    startDate: departure.startDate,
    capacity: 5,
  });

  const confirm = async (departureId: string, startTime: string, endTime: string) => {
    const row = await client.supplierCommitments.create({
      ...input,
      id: randomUUID(),
      departureId,
      endDate: input.startDate,
      startTime,
      endTime,
      required: false,
    });

    const requested = await client.supplierCommitments.update(
      changeFor(row, { action: 'request' }),
    );

    return client.supplierCommitments.update(
      changeFor(requested, { action: 'confirm', confirmedQuantity: 3 }),
    );
  };

  const first = await confirm(departure.id, '09:00', '10:00');
  const overlaps = await confirm(second.id, '09:30', '10:00');
  const adjacent = await confirm(third.id, '10:00', '11:00');

  const issues = async () =>
    new Map(
      (await client.supplierCommitments.list({ supplierId: supplier.id })).items.map((row) => [
        row.id,
        row.capacityConflict,
      ]),
    );

  expect(await issues()).toEqual(
    new Map([
      [first.id, true],
      [overlaps.id, true],
      [adjacent.id, false],
    ]),
  );
  await client.departures.cancel({ id: second.id, reason: 'Synthetic test cancellation' });
  expect(
    (await client.operations.readiness({ id: second.id })).warnings.map((note) => english(note)),
  ).toContain('Record the supplier outcome for 1 services on this cancelled departure.');
  expect((await issues()).get(first.id)).toBe(true);

  const cancel = changeFor(overlaps, {
    action: 'cancel',
    reason: 'Supplier confirmed cancellation',
  });

  const recorded = await client.supplierCommitments.update(cancel);

  expect(await client.supplierCommitments.update(cancel)).toEqual(recorded);
  expect((await issues()).get(first.id)).toBe(false);
  expect((await client.supplierCommitments.history({ id: overlaps.id })).items[0]).toMatchObject({
    reason: cancel.change.action === 'cancel' ? cancel.change.reason : '',
    terms: { status: 'cancelled' },
  });
});

it('keeps optional or unavailable services from blocking readiness but flags a required rescheduled service', async () => {
  const { client, input, departure } = await fixture();

  await expect(
    client.supplierCommitments.create({ ...input, id: randomUUID(), startTime: '10:00' }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  await expect(
    client.supplierCommitments.create({ ...input, id: randomUUID(), cancelBy: daysFromNow(60) }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

  const extra = await client.supplierCommitments.create({
    ...input,
    id: randomUUID(),
    required: false,
  });

  const sent = await client.supplierCommitments.update(changeFor(extra, { action: 'request' }));
  await client.supplierCommitments.update(
    changeFor(sent, { action: 'reject', reason: 'Camp is full' }),
  );
  expect((await client.operations.readiness({ id: departure.id })).ready).toBe(true);

  const required = await client.supplierCommitments.create(input);

  const requested = await client.supplierCommitments.update(
    changeFor(required, { action: 'request' }),
  );

  await client.supplierCommitments.update(
    changeFor(requested, { action: 'confirm', confirmedQuantity: 4 }),
  );
  expect((await client.operations.markReady({ id: departure.id })).ready).toBe(true);

  await client.departures.update({ id: departure.id, startDate: daysFromNow(35) });
  expect((await client.operations.readiness({ id: departure.id })).ready).toBe(false);
  expect((await client.supplierCommitments.list({ departureId: departure.id })).items).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: required.id, outsideDeparture: true })]),
  );
});
