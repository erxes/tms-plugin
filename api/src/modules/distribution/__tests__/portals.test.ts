import { describe, expect, it } from 'vite-plus/test';
import { addPortal, corePortal, setPortalsDown } from '#/test/fake-portals.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';

const agency = async (client: Client) =>
  client.channels.create({ name: 'Nomad Agency', kind: 'agent', commissionPercent: 10 });

describe('channels as portals travellers sign in to', () => {
  it('saves each channel as a portal in erxes, with its name and web addresses', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await agency(client);

    expect(channel.portalId).toBe(corePortal(org, channel.id)?.id);
    expect(corePortal(org, channel.id)).toMatchObject({ name: 'Nomad Agency', origins: [] });

    const changed = await client.channels.update({
      id: channel.id,
      name: 'Nomad Tours',
      origins: ['https://Nomad.example.mn', 'http://localhost:3000'],
    });

    expect(changed).toMatchObject({
      portalId: channel.portalId,
      origins: ['https://nomad.example.mn', 'http://localhost:3000'],
    });
    expect(corePortal(org, channel.id)).toMatchObject({
      id: channel.portalId,
      name: 'Nomad Tours',
      origins: ['https://nomad.example.mn', 'http://localhost:3000'],
    });
  });

  it('refuses web addresses erxes would refuse', async () => {
    const client = clientAs(newOrg());
    const channel = await agency(client);

    for (const origins of [
      ['http://nomad.example.mn'],
      ['https://nomad.example.mn/tours'],
      ['https://nomad.example.mn', 'https://NOMAD.example.mn'],
    ]) {
      await expect(client.channels.update({ id: channel.id, origins })).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
  });

  it('saves the portal when the channel is next opened if erxes was down', async () => {
    const org = newOrg();
    const client = clientAs(org);

    setPortalsDown(org, true);

    const channel = await agency(client);

    expect(channel.portalId).toBeNull();
    await expect(
      client.channels.update({ id: channel.id, origins: ['https://nomad.example.mn'] }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    await expect(client.channels.get({ id: channel.id })).resolves.toMatchObject({
      portalId: null,
    });

    setPortalsDown(org, false);

    const opened = await client.channels.get({ id: channel.id });

    expect(opened.portalId).toBe(corePortal(org, channel.id)?.id);
    expect(corePortal(org, channel.id)?.origins).toEqual(['https://nomad.example.mn']);
    expect((await client.channels.get({ id: channel.id })).portalId).toBe(opened.portalId);
  });

  it('lets a channel share a portal made in Settings › Portals, and leave it again', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await agency(client);
    const shared = addPortal(org, 'Temptation', ['https://temptation.example.mn']);

    const attached = await client.channels.attach({ id: channel.id, portalId: shared.id });

    expect(attached).toMatchObject({
      portalId: shared.id,
      portalShared: true,
      origins: ['https://temptation.example.mn'],
    });
    expect(corePortal(org, channel.id)?.id).toBe(shared.id);

    // Its web addresses are the portal's now: changing them on the channel is refused.
    await expect(
      client.channels.update({ id: channel.id, origins: ['https://elsewhere.example.mn'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    // A portal takes one channel: another is refused, and so is a portal that is not there.
    const second = await client.channels.create({ name: 'Steppe Tours', kind: 'agent' });

    await expect(
      client.channels.attach({ id: second.id, portalId: shared.id }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.channels.attach({ id: second.id, portalId: 'no-such-portal' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // The portals it may join are listed with the plugins already on them.
    const listed = await client.channels.portals({ id: channel.id });

    expect(listed.find((portal) => portal.id === shared.id)?.plugins).toContain('tms');

    // Off it again: the channel gets a portal of its own; the shared one stays the organisation's.
    const own = await client.channels.detach({ id: channel.id });

    expect(own.portalShared).toBe(false);
    expect(own.portalId).not.toBe(shared.id);
    expect(own.origins).toEqual(['https://temptation.example.mn']);
    await expect(client.channels.detach({ id: channel.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });
});
