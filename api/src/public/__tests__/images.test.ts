import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { editProduct, setCoreDown } from '#/test/fake-core.ts';
import { newOrg } from '#/test/helpers.ts';
import { shop, usePortalApi } from './portal.ts';

const { at, call } = usePortalApi();

const Images = z.object({ images: z.array(z.string()) });

const Listed = z.object({ items: z.array(Images) });

const pathsOf = (images: string[]) => images.map((url) => new URL(url).pathname);

const openImage = (path: string) => fetch(`${at.origin}${path}`, { redirect: 'manual' });

describe('tour photos', () => {
  it("shows the tour's product photos, main one first, and serves only a published tour's", async () => {
    const { org, client, tour, key } = await shop();

    if (!tour.productId) throw new Error('the tour has no product');

    editProduct(org, tour.productId, { imageIds: ['file-front', 'file-back'] });

    const photos = [
      `/public/images/${org}/${tour.id}/file-front`,
      `/public/images/${org}/${tour.id}/file-back`,
    ];

    const listed = Listed.parse((await call(key, 'GET', '/tours')).body);

    expect(listed.items.map((item) => pathsOf(item.images))).toEqual([photos]);
    expect(JSON.stringify(listed)).not.toContain('productId');

    const one = Images.parse((await call(key, 'GET', `/tours/${tour.id}`)).body);

    expect(pathsOf(one.images)).toEqual(photos);

    const front = await openImage(photos[0] ?? '');

    expect(front.status).toBe(302);
    expect(front.headers.get('location')).toBe('https://files.test/file-front');
    expect((await openImage(`/public/images/${org}/${tour.id}/file-other`)).status).toBe(404);
    expect((await openImage(`/public/images/${newOrg()}/${tour.id}/file-front`)).status).toBe(404);

    await client.tours.setStatus({ id: tour.id, status: 'archived' });

    expect((await openImage(photos[1] ?? '')).status).toBe(404);
  });

  it('lists tours with no photos when the product has none or core does not answer', async () => {
    const { org, tour, key } = await shop();

    expect(Images.parse((await call(key, 'GET', `/tours/${tour.id}`)).body).images).toEqual([]);

    if (!tour.productId) throw new Error('the tour has no product');

    editProduct(org, tour.productId, { imageIds: ['file-front'] });
    setCoreDown(org, 'products', true);

    const listed = await call(key, 'GET', '/tours');

    expect(listed.status).toBe(200);
    expect(Listed.parse(listed.body).items).toMatchObject([{ images: [] }]);
  });
});
