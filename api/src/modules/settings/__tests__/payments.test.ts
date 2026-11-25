import { describe, expect, it } from 'vite-plus/test';
import { addEbarimtConfig, removeEbarimtConfig } from '#/test/fake-ebarimt.ts';
import { addGateway, coreInvoices, removeGateway } from '#/test/fake-payments.ts';
import { auditOf, clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

const booked = async (org: string) => {
  const client = clientAs(org);
  const { departure } = await openDeparture(client);

  const booking = await client.bookings.create({
    departureId: departure.id,
    passengers: people(1),
  });

  return { client, booking };
};

const lastInvoice = (org: string) => coreInvoices(org).at(-1);

describe('payment accounts and eBarimt for bookings', () => {
  it('sends each invoice through the Tours default: its first account unless one is picked, and its eBarimt config', async () => {
    const org = newOrg();
    const qpay = addGateway(org, 'QPay main');
    const card = addGateway(org, 'Golomt card', { integrationName: 'Golomt' });
    const config = addEbarimtConfig(org, 'Main till');
    const { client, booking } = await booked(org);

    await client.settings.setPayments({
      gatewayIds: [card.id, qpay.id],
      ebarimtId: config.id,
      bankTransfer: null,
    });

    await expect(client.settings.payments({})).resolves.toMatchObject({
      gateways: [
        { id: qpay.id, name: 'QPay main', kind: 'QPay' },
        { id: card.id, name: 'Golomt card', kind: 'Golomt' },
      ],
      ebarimtConfigs: [{ id: config.id, name: 'Main till', isDefault: true, active: true }],
      gatewayIds: [card.id, qpay.id],
      ebarimtId: config.id,
    });
    await expect(client.payments.gateways({ bookingId: booking.id })).resolves.toEqual([
      { id: card.id, name: 'Golomt card', kind: 'Golomt' },
      { id: qpay.id, name: 'QPay main', kind: 'QPay' },
    ]);

    await client.payments.request({ bookingId: booking.id, amount: 100_000 });
    expect(lastInvoice(org)).toMatchObject({ gatewayId: card.id, ebarimtId: config.id });

    await client.payments.request({ bookingId: booking.id, amount: 100_000, gatewayId: qpay.id });
    expect(lastInvoice(org)).toMatchObject({ gatewayId: qpay.id, ebarimtId: config.id });
  });

  it('leaves the gateway and config to core’s defaults when none is picked, and offers every active account', async () => {
    const org = newOrg();
    const qpay = addGateway(org, 'QPay');

    addGateway(org, 'Old QPay', { status: 'disabled' });

    const { client, booking } = await booked(org);

    await expect(client.payments.gateways({ bookingId: booking.id })).resolves.toEqual([
      { id: qpay.id, name: 'QPay', kind: 'QPay' },
    ]);

    await client.payments.request({ bookingId: booking.id, amount: 100_000 });
    expect(lastInvoice(org)).toMatchObject({ gatewayId: 'gateway', ebarimtId: null });
  });

  it('passes over an account or config removed in core, and refuses an account the booking doesn’t offer', async () => {
    const org = newOrg();
    const first = addGateway(org, 'First');
    const second = addGateway(org, 'Second');
    const other = addGateway(org, 'Not offered');
    const config = addEbarimtConfig(org, 'Till');
    const { client, booking } = await booked(org);

    await client.settings.setPayments({
      gatewayIds: [first.id, second.id],
      ebarimtId: config.id,
      bankTransfer: null,
    });
    removeGateway(org, first.id);
    removeEbarimtConfig(org, config.id);

    await expect(client.settings.payments({})).resolves.toMatchObject({
      gatewayIds: [second.id],
      ebarimtId: null,
    });

    await client.payments.request({ bookingId: booking.id, amount: 100_000 });
    expect(lastInvoice(org)).toMatchObject({ gatewayId: second.id, ebarimtId: null });

    await expect(
      client.payments.request({ bookingId: booking.id, amount: 100_000, gatewayId: other.id }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('refuses accounts and configs core doesn’t have or has turned off, and records each change', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const off = addGateway(org, 'Turned off', { status: 'disabled' });
    const qpay = addGateway(org, 'QPay');

    await expect(
      client.settings.setPayments({ gatewayIds: [off.id], ebarimtId: null, bankTransfer: null }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      client.settings.setPayments({
        gatewayIds: ['no-such-gateway'],
        ebarimtId: null,
        bankTransfer: null,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      client.settings.setPayments({
        gatewayIds: [],
        ebarimtId: 'no-such-config',
        bankTransfer: null,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      client.settings.setPayments({
        gatewayIds: [qpay.id, qpay.id],
        ebarimtId: null,
        bankTransfer: null,
      }),
    ).rejects.toMatchObject({ status: 400 });

    await client.settings.setPayments({
      gatewayIds: [qpay.id],
      ebarimtId: null,
      bankTransfer: null,
    });
    await client.settings.setPayments({
      gatewayIds: [qpay.id],
      ebarimtId: null,
      bankTransfer: null,
    });

    const changes = (await auditOf(org)).filter(
      (entry) => entry.action === 'tms.settings.payments_changed',
    );

    expect(changes).toHaveLength(1);
  });

  it('gives a channel its own accounts and config, each falling back to the Tours default', async () => {
    const org = newOrg();
    const tours = addGateway(org, 'Tours QPay');
    const own = addGateway(org, 'Website card');
    const config = addEbarimtConfig(org, 'Tours till');
    const client = clientAs(org);
    const channel = await client.channels.create({ name: 'Website', kind: 'website' });

    await client.settings.setPayments({
      gatewayIds: [tours.id],
      ebarimtId: config.id,
      bankTransfer: null,
    });

    await expect(client.settings.payments({ channelId: channel.id })).resolves.toMatchObject({
      gatewayIds: [],
      ebarimtId: null,
    });

    await client.settings.setPayments({
      channelId: channel.id,
      gatewayIds: [own.id],
      ebarimtId: null,
      bankTransfer: null,
    });

    await expect(client.settings.payments({ channelId: channel.id })).resolves.toMatchObject({
      gatewayIds: [own.id],
      ebarimtId: null,
    });
    await expect(client.settings.payments({})).resolves.toMatchObject({
      gatewayIds: [tours.id],
      ebarimtId: config.id,
    });

    const { tour, departure } = await openDeparture(client);

    await client.listings.save({ channelId: channel.id, tourId: tour.id });

    const booking = await client.bookings.create({
      departureId: departure.id,
      channelId: channel.id,
      passengers: people(1),
    });

    await client.payments.request({ bookingId: booking.id, amount: 100_000 });
    expect(lastInvoice(org)).toMatchObject({ gatewayId: own.id, ebarimtId: config.id });
    expect(
      (await auditOf(org)).some(
        (entry) =>
          entry.action === 'tms.channel.payments_changed' && entry.target_id === channel.id,
      ),
    ).toBe(true);
  });

  it('keeps each organisation’s choice and core’s accounts to itself', async () => {
    const org = newOrg();
    const qpay = addGateway(org, 'QPay');
    const client = clientAs(org);
    const channel = await client.channels.create({ name: 'Website', kind: 'website' });

    await client.settings.setPayments({
      gatewayIds: [qpay.id],
      ebarimtId: null,
      bankTransfer: null,
    });

    const other = clientAs(newOrg());

    await expect(other.settings.payments({})).resolves.toEqual({
      gateways: [],
      ebarimtConfigs: [],
      gatewayIds: [],
      ebarimtId: null,
      bankTransfer: null,
    });
    await expect(other.settings.payments({ channelId: channel.id })).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      other.settings.setPayments({ gatewayIds: [qpay.id], ebarimtId: null, bankTransfer: null }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('lets only a member who manages settings see or change them', async () => {
    const org = newOrg();
    const viewer = clientAs(org, ['tms.tour.view', 'tms.payment.manage']);

    await expect(viewer.settings.payments({})).rejects.toMatchObject({ status: 403 });
    await expect(
      viewer.settings.setPayments({ gatewayIds: [], ebarimtId: null, bankTransfer: null }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
