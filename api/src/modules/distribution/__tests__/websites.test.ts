import { describe, expect, it } from 'vite-plus/test';
import { coreWebsite, setWebsitesDown } from '#/test/fake-websites.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';

const agency = async (client: Client) =>
  client.channels.create({ name: 'Nomad Agency', kind: 'agent', commissionPercent: 10 });

describe('channels as websites travellers sign in to', () => {
  it('saves each channel as a website in erxes, with its name and web addresses', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const channel = await agency(client);

    expect(channel.websiteId).toBe(coreWebsite(org, channel.id)?.id);
    expect(coreWebsite(org, channel.id)).toMatchObject({ name: 'Nomad Agency', origins: [] });

    const changed = await client.channels.update({
      id: channel.id,
      name: 'Nomad Tours',
      origins: ['https://Nomad.example.mn', 'http://localhost:3000'],
    });

    expect(changed).toMatchObject({
      websiteId: channel.websiteId,
      origins: ['https://nomad.example.mn', 'http://localhost:3000'],
    });
    expect(coreWebsite(org, channel.id)).toMatchObject({
      id: channel.websiteId,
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

  it('saves the website when the channel is next opened if erxes was down', async () => {
    const org = newOrg();
    const client = clientAs(org);

    setWebsitesDown(org, true);

    const channel = await agency(client);

    expect(channel.websiteId).toBeNull();
    await expect(
      client.channels.update({ id: channel.id, origins: ['https://nomad.example.mn'] }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    await expect(client.channels.get({ id: channel.id })).resolves.toMatchObject({
      websiteId: null,
    });

    setWebsitesDown(org, false);

    const opened = await client.channels.get({ id: channel.id });

    expect(opened.websiteId).toBe(coreWebsite(org, channel.id)?.id);
    expect(coreWebsite(org, channel.id)?.origins).toEqual(['https://nomad.example.mn']);
    expect((await client.channels.get({ id: channel.id })).websiteId).toBe(opened.websiteId);
  });
});
