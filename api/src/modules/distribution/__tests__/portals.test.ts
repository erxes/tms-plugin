import { describe, expect, it } from 'vite-plus/test';
import { addPortal, corePortal, setPortalsDown } from '#/test/fake-portals.ts';
import { auditOf, type Client, clientAs, newOrg } from '#/test/helpers.ts';
import type { PortalChoice } from '../portals.ts';

const newPortal = (name: string, origins: string[] = []): PortalChoice => ({
  kind: 'new',
  name,
  origins,
});

const agency = async (client: Client, portal?: PortalChoice) =>
  client.channels.create({ name: 'Nomad Agency', kind: 'agent', commissionPercent: 10, portal });

describe('channels on portals travellers sign in to', () => {
  it('makes a new portal when the member picks one, with its name and web addresses', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const channel = await agency(
      client,
      newPortal('Nomad Travel', ['https://Nomad.example.mn', 'http://localhost:3000']),
    );

    expect(channel.portalId).toBe(corePortal(org, channel.id)?.id);
    expect(corePortal(org, channel.id)).toMatchObject({
      name: 'Nomad Travel',
      origins: ['https://nomad.example.mn', 'http://localhost:3000'],
    });
    expect((await auditOf(org)).map((entry) => entry.action)).toContain('tms.channel.portal_set');
  });

  it('refuses web addresses erxes would refuse', async () => {
    const client = clientAs(newOrg());

    for (const origins of [
      ['http://nomad.example.mn'],
      ['https://nomad.example.mn/tours'],
      ['https://nomad.example.mn', 'https://NOMAD.example.mn'],
    ]) {
      await expect(agency(client, newPortal('Nomad', origins))).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
  });

  it('puts a new channel on a portal made in Settings › Portals', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const shared = addPortal(org, 'Temptation', ['https://temptation.example.mn']);

    const channel = await agency(client, { kind: 'existing', portalId: shared.id });

    expect(channel.portalId).toBe(shared.id);
    expect(corePortal(org, channel.id)).toMatchObject({
      id: shared.id,
      name: 'Temptation',
      origins: ['https://temptation.example.mn'],
    });

    // The portals are listed with the plugins already on them, without a channel to ask for.
    const listed = await client.channels.portals({});

    expect(listed.find((portal) => portal.id === shared.id)?.plugins).toContain('tms');
  });

  it('refuses a portal that already has a channel, or is not there, and makes no channel', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const shared = addPortal(org, 'Temptation');

    await client.channels.create({
      name: 'Steppe Tours',
      portal: { kind: 'existing', portalId: shared.id },
    });

    await expect(agency(client, { kind: 'existing', portalId: shared.id })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      agency(client, { kind: 'existing', portalId: 'no-such-portal' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await client.channels.list({ search: 'Nomad' })).items).toEqual([]);
  });

  it('makes no portal for a channel without one, not even when it is opened or changed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await agency(client);

    expect(channel.portalId).toBeNull();
    expect((await client.channels.get({ id: channel.id })).portalId).toBeNull();
    expect(
      (await client.channels.update({ id: channel.id, name: 'Nomad Tours' })).portalId,
    ).toBeNull();
    expect(await client.channels.portals({})).toEqual([]);
    expect(corePortal(org, channel.id)).toBeUndefined();
  });

  it('never renames the portal when the channel is renamed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await agency(client, newPortal('Nomad Travel'));

    await client.channels.update({ id: channel.id, name: 'Nomad Tours' });

    expect(corePortal(org, channel.id)).toMatchObject({ name: 'Nomad Travel' });
  });

  it('still makes the channel when erxes is down, without a portal', async () => {
    const org = newOrg();
    const client = clientAs(org);

    setPortalsDown(org, true);

    const channel = await agency(client, newPortal('Nomad Travel'));

    expect(channel.portalId).toBeNull();

    setPortalsDown(org, false);

    expect((await client.channels.get({ id: channel.id })).portalId).toBeNull();
  });

  it('moves a channel to a portal made in Settings › Portals, and to a new one', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await agency(client);
    const shared = addPortal(org, 'Temptation', ['https://temptation.example.mn']);

    const moved = await client.channels.setPortal({
      id: channel.id,
      portal: { kind: 'existing', portalId: shared.id },
    });

    expect(moved.portalId).toBe(shared.id);
    expect(corePortal(org, channel.id)?.id).toBe(shared.id);

    // A new portal: the shared one stays the organisation's, without the channel.
    const own = await client.channels.setPortal({
      id: channel.id,
      portal: newPortal('Nomad Travel', ['https://nomad.example.mn']),
    });

    expect(own.portalId).not.toBe(shared.id);
    expect(corePortal(org, channel.id)).toMatchObject({
      id: own.portalId,
      name: 'Nomad Travel',
      origins: ['https://nomad.example.mn'],
    });
    expect(await client.channels.portals({})).toEqual(
      expect.arrayContaining([
        { id: shared.id, name: 'Temptation', plugins: [] },
        { id: own.portalId, name: 'Nomad Travel', plugins: ['tms'] },
      ]),
    );

    // Another channel can't take a portal that has one.
    const second = await client.channels.create({ name: 'Steppe Tours', kind: 'agent' });

    await expect(
      client.channels.setPortal({
        id: second.id,
        portal: { kind: 'existing', portalId: own.portalId ?? '' },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
