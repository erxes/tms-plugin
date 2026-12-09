import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';
import { usePortalApi, websiteShop } from './portal.ts';

// Who may change a channel's website in Settings › Website: managers draft and preview, members
// who may list tours publish, and another company sees none of it.

usePortalApi();

describe('who may change a website', () => {
  it('lets a channel manager save and preview, publishing needs listing tours too', async () => {
    const { org, client, channel, draft } = await websiteShop();
    const manager = clientAs(org, [PERMISSIONS.view, PERMISSIONS.channelManage], 'manager');
    const viewer = clientAs(org, [PERMISSIONS.view, PERMISSIONS.channelPublish], 'viewer');

    await manager.website.save({ channelId: channel.id, draft });
    await manager.website.preview({ channelId: channel.id });
    await expect(manager.website.publish({ channelId: channel.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    for (const attempt of [
      () => viewer.website.get({ channelId: channel.id }),
      () => viewer.website.save({ channelId: channel.id, draft }),
      () => viewer.website.preview({ channelId: channel.id }),
      () => viewer.website.publish({ channelId: channel.id }),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }

    expect((await client.website.publish({ channelId: channel.id })).publishedBy).toBe(
      `user-${org}`,
    );
  });

  it('shows another company no channel of this one', async () => {
    const { channel, draft } = await websiteShop();
    const stranger = clientAs(newOrg(), ALL);

    await expect(stranger.website.get({ channelId: channel.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(stranger.website.save({ channelId: channel.id, draft })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(stranger.website.publish({ channelId: channel.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
