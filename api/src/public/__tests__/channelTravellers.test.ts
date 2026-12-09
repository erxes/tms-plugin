import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { coreCustomers } from '#/test/fake-core.ts';
import { shop, text, usePortalApi } from './portal.ts';

// Who a sales channel's booking makes a customer in erxes: the booker, and passengers with an email
// or phone of their own. A companion known only by name travels on the booking alone, so a website
// never makes a duplicate customer from a typed name (docs/architecture.md).

const { call } = usePortalApi();

const booked = async (
  passengers: Record<string, unknown>[],
  contact: Record<string, unknown> = {},
) => {
  const site = await shop(10);
  const before = coreCustomers(site.org).length;

  const made = await call(site.key, 'POST', '/bookings', {
    departureId: site.departure.id,
    contactName: 'Bat Dorj',
    contactEmail: 'bat@example.mn',
    contactPhone: '+97699001122',
    ...contact,
    passengers,
    idempotencyKey: randomUUID(),
  });

  const detail = await site.client.bookings.get({ id: text(made.body.id) });

  return { ...site, made, detail, added: () => coreCustomers(site.org).length - before };
};

describe('a channel booking’s travellers', () => {
  it('makes the booker who travels one customer, and name-only companions travellers on the booking', async () => {
    const { detail, added } = await booked([
      { firstName: 'Bat', lastName: 'Dorj', email: 'bat@example.mn', phone: '+97699001122' },
      { firstName: 'Anu', lastName: 'Dorj' },
      {
        firstName: 'Temuulen',
        lastName: 'Bat',
        documentNumber: 'E7654321',
        passengerType: 'child',
      },
    ]);

    expect(added()).toBe(1);
    expect(detail.passengers.map((row) => [row.firstName, row.travellerOnly])).toEqual([
      ['Bat', false],
      ['Anu', true],
      ['Temuulen', true],
    ]);
    expect(detail.customerId).toBe(detail.passengers[0]?.customerId);
  });

  it('makes no new customer when the same companions book again', async () => {
    const site = await shop(10);
    const before = coreCustomers(site.org).length;

    for (let time = 0; time < 2; time += 1) {
      const made = await call(site.key, 'POST', '/bookings', {
        departureId: site.departure.id,
        contactName: 'Bat Dorj',
        contactEmail: 'bat@example.mn',
        passengers: [{ firstName: 'Anu' }, { firstName: 'Saraa' }],
      });

      expect(made.status).toBe(200);
    }

    expect(coreCustomers(site.org).length - before).toBe(1);
  });

  it('keeps a companion typed with the booker’s email off the booker’s customer record', async () => {
    const { org, detail, added } = await booked([
      { firstName: 'Anu', lastName: 'Dorj', email: 'bat@example.mn' },
    ]);

    const booker = coreCustomers(org).find((customer) => customer.id === detail.customerId);

    expect(added()).toBe(1);
    expect(detail.passengers[0]).toMatchObject({ firstName: 'Anu', travellerOnly: true });
    expect(booker?.firstName).toBe('Bat');
  });

  it('makes a companion with an email of their own a customer, found or made', async () => {
    const { detail, added } = await booked([{ firstName: 'Saraa', email: 'saraa@example.mn' }]);

    expect(added()).toBe(2);
    expect(detail.passengers[0]).toMatchObject({ travellerOnly: false });
  });

  it('makes the first passenger the booker when the channel names no contact', async () => {
    const { detail, added } = await booked(
      [{ firstName: 'Bold', email: 'bold@example.mn' }, { firstName: 'Anu' }],
      { contactName: '', contactEmail: '', contactPhone: '' },
    );

    expect(added()).toBe(1);
    expect(detail.passengers.map((row) => row.travellerOnly)).toEqual([false, true]);
  });

  it('lists booking-only travellers on the manifest by the names typed', async () => {
    const { client, key, departure, made } = await booked([
      { firstName: 'Bat', lastName: 'Dorj', email: 'bat@example.mn', phone: '+97699001122' },
      { firstName: 'Anu', lastName: 'Dorj' },
    ]);

    await call(key, 'POST', `/bookings/${text(made.body.id)}/confirm`);

    const { passengers } = await client.operations.manifest({ departureId: departure.id });

    expect(passengers.map((row) => row.firstName).toSorted()).toEqual(['Anu', 'Bat']);
  });
});
