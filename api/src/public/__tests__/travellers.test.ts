import { describe, expect, it } from 'vite-plus/test';
import { addCustomer, coreCustomers } from '#/test/fake-core.ts';
import { channelOnPortal, shop, text, tokens, usePortalApi } from './portal.ts';

const { call, book, asTraveller } = usePortalApi();

/** Office words a channel never reads: how a passenger row is kept, or how a price line is worded. */
const OFFICE_ONLY = ['travellerOnly', 'takesSeat', 'labelKey', '"reference"'];

describe('portal API and traveller-only passengers', () => {
  it('shows a channel its booking as before, without the office flags', async () => {
    const { departure, key } = await shop(10);
    const made = await book(key, departure.id);
    const got = await call(key, 'GET', `/bookings/${text(made.body.id)}`);

    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ passengers: [{ firstName: 'Guest 0' }, {}] });

    for (const field of OFFICE_ONLY) {
      expect(JSON.stringify(made.body)).not.toContain(field);
      expect(JSON.stringify(got.body)).not.toContain(field);
    }
  });

  it('keeps a channel booking every passenger a customer, even when told otherwise', async () => {
    const { org, client, departure, key } = await shop(10);
    const customers = coreCustomers(org).length;

    const made = await call(key, 'POST', '/bookings', {
      departureId: departure.id,
      contactName: 'Bat',
      contactEmail: 'bat@example.mn',
      passengers: [
        { firstName: 'Bat', email: 'bat@example.mn' },
        { firstName: 'Dorj', email: 'dorj@example.mn', travellerOnly: true },
      ],
    });

    expect(text(made.body.id)).not.toBe('');
    expect(coreCustomers(org)).toHaveLength(customers + 2);

    const detail = await client.bookings.get({ id: text(made.body.id) });

    expect(detail.passengers.map((row) => row.travellerOnly)).toEqual([false, false]);
  });

  it('shows a signed-in traveller their own booking under /me, without the office flags', async () => {
    const { org, departure, key, portalId } = await shop(10);

    const customer = addCustomer(org, {
      firstName: 'Saraa',
      lastName: 'Dorj',
      primaryEmail: 'saraa@example.mn',
      primaryPhone: '99112233',
    });

    const me = { key, token: await tokens().customer(org, customer.id, portalId) };
    const customers = coreCustomers(org).length;

    const made = await call(
      key,
      'POST',
      '/bookings',
      {
        departureId: departure.id,
        contactName: 'Saraa Dorj',
        contactEmail: 'saraa@example.mn',
        passengers: [
          { firstName: 'Saraa', email: 'saraa@example.mn' },
          { firstName: 'Anu', email: 'anu@example.mn', travellerOnly: true },
        ],
      },
      me.token,
    );

    expect(made.status).toBe(200);
    // The companion is a customer as every channel passenger is: one new, the traveller known.
    expect(coreCustomers(org)).toHaveLength(customers + 1);

    const shown = await asTraveller(me, 'GET', `/me/bookings/${text(made.body.number)}`);

    expect(shown.status).toBe(200);

    for (const field of OFFICE_ONLY) expect(JSON.stringify(shown.body)).not.toContain(field);
  });

  it("never shows an office booking's traveller-only passengers to a channel, its own or another", async () => {
    const { org, client, departure, key } = await shop(10);
    const rival = await channelOnPortal(org, client, 'Rival');
    const other = await shop(10);

    const office = await client.bookings.create({
      departureId: departure.id,
      contactName: 'Saraa',
      contactPhone: '+97699001122',
      passengers: [
        { firstName: 'Saraa', phone: '+97699001122' },
        { travellerOnly: true, firstName: 'Anu', documentNumber: 'E1234567' },
      ],
    });

    const fromChannel = await book(key, departure.id);

    const answers = await Promise.all([
      call(key, 'GET', `/bookings/${office.id}`),
      call(rival.key, 'GET', `/bookings/${office.id}`),
      call(rival.key, 'GET', `/bookings/${text(fromChannel.body.id)}`),
      call(other.key, 'GET', `/bookings/${office.id}`),
      call(other.key, 'GET', `/bookings/${text(fromChannel.body.id)}`),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404, 404]);
    expect(JSON.stringify(answers)).not.toContain('E1234567');
    expect(JSON.stringify(answers)).not.toContain('Anu');
  });
});
