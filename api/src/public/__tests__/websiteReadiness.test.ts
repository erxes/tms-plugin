import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';
import { addGateway } from '#/test/fake-payments.ts';
import { corePortal, setPortalsDown } from '#/test/fake-portals.ts';
import { shop, usePortalApi } from './portal.ts';

// What Settings › Website warns a member about before travellers find it: no way to pay, tours sold
// with no cancellation policy, and a portal no one can sign in to or get a code from.

usePortalApi();

const KHAN = {
  offered: true,
  bankCode: '050000',
  accountNumber: '5012345678',
  recipient: 'Tal Tours',
};

describe('what a website lacks', () => {
  it('counts the ways to pay: the channel’s payment accounts and a bank account to transfer to', async () => {
    const { org, client, channel } = await shop();
    const ask = () => client.website.readiness({ channelId: channel.id });

    expect(await ask()).toMatchObject({ gateways: 0, bankTransfer: false });

    addGateway(org, 'QPay');
    await client.settings.setPayments({ gatewayIds: [], ebarimtId: null, bankTransfer: KHAN });

    expect(await ask()).toMatchObject({ gateways: 1, bankTransfer: true });
  });

  it('names tours sold with no cancellation policy, unless the company has one for them', async () => {
    const { client, channel, tour } = await shop();
    const ask = () => client.website.readiness({ channelId: channel.id });

    expect((await ask()).toursWithoutPolicy).toEqual([]);

    await client.tours.update({ id: tour.id, cancellationPolicy: [] });
    await client.settings.update({ defaultCancellationPolicy: [] });

    expect((await ask()).toursWithoutPolicy.map((one) => one.id)).toEqual([tour.id]);

    await client.settings.update({
      defaultCancellationPolicy: [{ daysBefore: 14, refundPercent: 50 }],
    });

    expect((await ask()).toursWithoutPolicy).toEqual([]);
  });

  it('says how the portal signs customers in, and when core does not answer', async () => {
    const { org, client, channel, portalId } = await shop();
    const ask = () => client.website.readiness({ channelId: channel.id });
    const portal = corePortal(org, channel.id);

    expect(portal?.id).toBe(portalId);
    expect(await ask()).toMatchObject({
      portalId,
      portalAnswered: true,
      emailSignIn: true,
      mailConnection: false,
      phoneSignIn: true,
      phoneDelivery: 'text',
      smsConnection: false,
    });

    if (portal) {
      portal.emailSignIn = false;
      portal.phoneTexts = false;
    }

    expect(await ask()).toMatchObject({ emailSignIn: false, phoneDelivery: 'none' });

    setPortalsDown(org, true);
    expect(await ask()).toMatchObject({ portalAnswered: false });
    setPortalsDown(org, false);
  });

  it('is for channel managers of the company only', async () => {
    const { org, channel } = await shop();
    const viewer = clientAs(org, [PERMISSIONS.view], 'viewer');
    const stranger = clientAs(newOrg(), ALL);

    await expect(viewer.website.readiness({ channelId: channel.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(stranger.website.readiness({ channelId: channel.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
