import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addField } from '#/test/fake-core.ts';
import { auditOf, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

describe('custom fields on TMS records', () => {
  it('keeps the values core checked, per record, and clears one with null', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);
    const guide = addField(org, { recordType: 'tms.departure', type: 'text' });
    const seats = addField(org, { recordType: 'tms.departure', type: 'number' });

    await expect(client.properties.get({ type: 'departure', id: departure.id })).resolves.toEqual(
      {},
    );

    await client.properties.save({
      type: 'departure',
      id: departure.id,
      patch: { [guide.id]: 'Bold', [seats.id]: 4 },
    });

    const cleared = await client.properties.save({
      type: 'departure',
      id: departure.id,
      patch: { [seats.id]: null },
    });

    expect(cleared).toEqual({ [guide.id]: 'Bold' });
    await expect(client.properties.get({ type: 'departure', id: departure.id })).resolves.toEqual({
      [guide.id]: 'Bold',
    });
    await expect(client.properties.get({ type: 'tour', id: tour.id })).resolves.toEqual({});
    expect((await auditOf(org)).map((entry) => entry.action)).toContain(
      'tms.departure.properties_changed',
    );
  });

  it("refuses what core refuses, another type's field, a missing record and other organisations", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client);
    const rating = addField(org, { recordType: 'tms.tour', type: 'select', options: ['A', 'B'] });

    await expect(
      client.properties.save({ type: 'tour', id: tour.id, patch: { [rating.id]: 'C' } }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      status: 400,
      data: { issues: [{ path: ['patch', rating.id] }] },
    });
    await expect(
      client.properties.save({ type: 'departure', id: departure.id, patch: { [rating.id]: 'A' } }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      status: 400,
      data: { issues: [{ path: ['patch', rating.id] }] },
    });
    await expect(
      client.properties.save({ type: 'tour', id: 'no-such-tour', patch: { [rating.id]: 'A' } }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await client.properties.save({ type: 'tour', id: tour.id, patch: { [rating.id]: 'A' } });

    await expect(
      clientAs(newOrg()).properties.get({ type: 'tour', id: tour.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it("needs the record type's view to read and its manage permission to change", async () => {
    const org = newOrg();
    const { tour } = await openDeparture(clientAs(org));
    const field = addField(org, { recordType: 'tms.tour', type: 'text' });
    const viewer = clientAs(org, [PERMISSIONS.view]);

    await expect(viewer.properties.get({ type: 'tour', id: tour.id })).resolves.toEqual({});
    await expect(
      viewer.properties.save({ type: 'tour', id: tour.id, patch: { [field.id]: 'x' } }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      clientAs(org, [PERMISSIONS.view]).properties.get({ type: 'booking', id: 'any' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('checks the field values a create sends and asks for the required ones', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const note = addField(org, { recordType: 'tms.tour', type: 'text' });
    const needed = addField(org, { recordType: 'tms.tour', type: 'text', required: true });

    await expect(
      client.tours.create({ name: 'No fields', durationDays: 1, currency: 'MNT' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      client.tours.create({
        name: 'Wrong type',
        durationDays: 1,
        currency: 'MNT',
        values: { [note.id]: 'VIP', [needed.id]: 12 },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    const tour = await client.tours.create({
      name: 'With fields',
      durationDays: 1,
      currency: 'MNT',
      values: { [note.id]: 'VIP', [needed.id]: 'yes' },
    });

    await expect(client.properties.get({ type: 'tour', id: tour.id })).resolves.toEqual({
      [note.id]: 'VIP',
      [needed.id]: 'yes',
    });
  });
});
