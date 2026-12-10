import { randomUUID } from 'node:crypto';
import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addFile } from '#/test/fake-files.ts';
import { ALL, auditEntriesOf, clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';

import { changeFor, fixture } from './commitment-fixture.ts';

it('records requests and partial confirmations, preserves old terms and blocks readiness on material changes', async () => {
  const { org, client, departure, supplier, input } = await fixture();
  const planned = await client.supplierCommitments.create(input);

  expect(await client.supplierCommitments.create(input)).toEqual(planned);
  await expect(
    client.supplierCommitments.create({ ...input, title: 'Other' }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(
    client.supplierCommitments.update(
      changeFor(planned, { action: 'confirm', confirmedQuantity: 4 }),
    ),
  ).rejects.toMatchObject({ code: 'CONFLICT' });

  const requested = await client.supplierCommitments.update(
    changeFor(planned, { action: 'request' }),
  );

  expect((await client.supplierCommitments.list({ supplierId: supplier.id })).items).toMatchObject([
    { status: 'requested', overdue: true, cancelBy: input.cancelBy },
  ]);

  const terms = {
    action: 'confirm',
    confirmedQuantity: 2,
    reference: 'GER-129',
    agreedAmount: 3650,
    agreedCurrency: 'USD',
  } as const;

  const command = changeFor(requested, terms);

  const [confirmed, retried] = await Promise.all([
    client.supplierCommitments.update(command),
    client.supplierCommitments.update(command),
  ]);

  expect(confirmed).toEqual(retried);
  expect(confirmed).toMatchObject({
    status: 'confirmed',
    agreedAmount: 3650,
    agreedCurrency: 'USD',
  });
  await expect(client.operations.markReady({ id: departure.id })).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(await client.costs.list({ departureId: departure.id })).toEqual([]);

  const reopened = await client.supplierCommitments.update(
    changeFor(confirmed, {
      action: 'edit',
      fields: {
        startDate: daysFromNow(31),
        quantity: 5,
      },
    }),
  );

  expect(reopened).toMatchObject({
    status: 'reconfirmation_required',
    confirmedQuantity: null,
    agreedAmount: null,
    reference: '',
  });

  const requestedAgain = await client.supplierCommitments.update(
    changeFor(reopened, { action: 'request' }),
  );

  const request = changeFor(requestedAgain, {
    ...terms,
    confirmedQuantity: 5,
    reference: 'GER-130',
  });

  const contenders = await Promise.allSettled([
    client.supplierCommitments.update(request),
    client.supplierCommitments.update({ ...request, requestId: randomUUID() }),
  ]);

  expect(contenders.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
  expect((await client.operations.markReady({ id: departure.id })).ready).toBe(true);

  const history = await client.supplierCommitments.history({ id: planned.id });
  expect(history.items.map(({ action }) => action)).toEqual([
    'confirm',
    'request',
    'edit',
    'confirm',
    'request',
    'plan',
  ]);
  expect(history.items.find(({ version }) => version === 3)?.terms).toMatchObject({
    reference: 'GER-129',
    startDate: input.startDate,
    confirmedQuantity: 2,
    quantity: 4,
    supplierName: supplier.name,
  });
  expect(await auditEntriesOf(org, 'tms.supplier_commitment.confirm')).toMatchObject([
    { target_id: departure.id, actor_user_id: `user-${org}`, changes: { version: 3 } },
    { target_id: departure.id, actor_user_id: `user-${org}`, changes: { version: 6 } },
  ]);
});

it('keeps other organisations, read-only members and finance-restricted staff inside their boundaries', async () => {
  const { org, client, departure, supplier, input } = await fixture();
  const other = clientAs(newOrg());
  const viewer = clientAs(org, [PERMISSIONS.view]);
  const operator = clientAs(org, [PERMISSIONS.view, PERMISSIONS.operationManage]);

  const noCost = clientAs(
    org,
    ALL.filter((permission) => permission !== PERMISSIONS.costView),
  );

  const planned = await client.supplierCommitments.create({
    ...input,
    agreedAmount: 180,
    agreedCurrency: 'JPY',
  });

  expect((await other.supplierCommitments.list({ departureId: departure.id })).items).toEqual([]);
  expect((await other.supplierCommitments.list({ supplierId: supplier.id })).items).toEqual([]);
  await expect(other.supplierCommitments.history({ id: planned.id })).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(
    other.supplierCommitments.create({ ...input, id: randomUUID() }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });

  const request = changeFor(planned, { action: 'request' });
  await expect(other.supplierCommitments.update(request)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(viewer.supplierCommitments.update(request)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(
    viewer.supplierCommitments.create({ ...input, id: randomUUID() }),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  expect((await viewer.supplierCommitments.list({ supplierId: supplier.id })).items).toMatchObject([
    { agreedAmount: null, agreedCurrency: null },
  ]);
  expect((await noCost.supplierCommitments.history({ id: planned.id })).items).toMatchObject([
    { terms: { agreedAmount: null, agreedCurrency: null } },
  ]);
  await expect(
    operator.supplierCommitments.update(
      changeFor(planned, { action: 'edit', fields: { agreedAmount: 99 } }),
    ),
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(
    client.supplierCommitments.create({ ...input, id: randomUUID(), agreedAmount: 99 }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

  const requested = await operator.supplierCommitments.update(request);
  expect(requested).toMatchObject({ status: 'requested', agreedAmount: null });
  expect((await client.supplierCommitments.history({ id: planned.id })).items).toMatchObject([
    { terms: { agreedAmount: 180, agreedCurrency: 'JPY' } },
    { terms: { agreedAmount: 180 } },
  ]);
});

it('accepts only owned, private ready evidence and keeps it in previous confirmation history', async () => {
  const { org, client, input } = await fixture();
  const planned = await client.supplierCommitments.create(input);

  const requested = await client.supplierCommitments.update(
    changeFor(planned, { action: 'request' }),
  );

  const actorId = `user-${org}`;
  const own = addFile(org, { name: 'confirmation.pdf', contentType: 'application/pdf', actorId });

  const confirm = (evidenceFileId: string) =>
    client.supplierCommitments.update(
      changeFor(requested, { action: 'confirm', confirmedQuantity: 4, evidenceFileId }),
    );

  await expect(confirm(addFile(newOrg(), { actorId }).id)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });
  await expect(confirm(addFile(org, { actorId, public: true }).id)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(confirm(addFile(org, { actorId, status: 'pending' }).id)).rejects.toMatchObject({
    code: 'FORBIDDEN',
  });
  await expect(confirm(addFile(org).id)).rejects.toMatchObject({ code: 'FORBIDDEN' });

  const confirmed = await confirm(own.id);

  const changed = await client.supplierCommitments.update(
    changeFor(confirmed, {
      action: 'edit',
      fields: { endDate: daysFromNow(31) },
    }),
  );

  expect(changed).toMatchObject({ status: 'reconfirmation_required', evidenceFileId: null });
  expect((await client.supplierCommitments.history({ id: planned.id })).items).toMatchObject([
    { terms: { evidenceFileId: null } },
    { terms: { evidenceFileId: own.id } },
    { terms: { evidenceFileId: null } },
    { terms: { evidenceFileId: null } },
  ]);
});
