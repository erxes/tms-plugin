import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { websitePreviews } from '#/db/schema/website.ts';
import { addFile } from '#/test/fake-files.ts';
import { newOrg, openDeparture } from '#/test/helpers.ts';
import { browserToken } from './access.ts';
import { channelOnPortal, shop, usePortalApi, websiteShop } from './portal.ts';

// A channel's website as the company sets it in Settings › Website and the website server reads
// it: draft and published kept apart, previews by link, pictures, words in two languages, and
// every company and channel to its own.

const { at, call } = usePortalApi();

const View = z.object({
  status: z.enum(['published', 'blank', 'preview']),
  version: z.string(),
  name: z.string(),
  languages: z.array(z.string()),
  defaultLanguage: z.string(),
  colours: z.object({ primary: z.string(), accent: z.string() }),
  logo: z.string().nullable(),
  hero: z.string().nullable(),
  headline: z.object({ mn: z.string(), en: z.string() }),
  about: z.object({ mn: z.string(), en: z.string() }),
  email: z.string(),
  legal: z.object({ terms: z.string(), privacy: z.string(), booking: z.string() }),
  featuredTourIds: z.array(z.string()),
  destinations: z.array(z.string()),
});

const viewOf = async (key: string, preview?: string) => {
  const answer = await call(key, 'GET', `/site/website${preview ? `?preview=${preview}` : ''}`);

  return { status: answer.status, body: answer.body };
};

const shown = async (key: string, preview?: string) =>
  View.parse((await viewOf(key, preview)).body);

const openImage = (url: string) =>
  fetch(`${at.origin}${new URL(url).pathname}${new URL(url).search}`, { redirect: 'manual' });

describe('a website’s draft and published version', () => {
  it('shows visitors the channel’s name until published, and only what was published after', async () => {
    const { org, client, channel, key, draft } = await websiteShop();

    // Never published: the channel's name and the default colours, nothing invented.
    expect(await shown(key)).toMatchObject({
      status: 'blank',
      name: 'Website',
      languages: ['mn', 'en'],
      defaultLanguage: 'mn',
      colours: { primary: '#1d4ed8', accent: '#0f766e' },
      email: '',
      headline: { mn: '', en: '' },
      legal: { terms: '', privacy: '', booking: '' },
    });

    const saved = await client.website.save({ channelId: channel.id, draft });

    expect(saved).toMatchObject({ changed: true, published: null });
    expect(saved.draft.colours.primary).toBe('#9a3412');
    // Saving changes the draft only: visitors still see the blank website.
    expect(await shown(key)).toMatchObject({ status: 'blank', name: 'Website', email: '' });

    const published = await client.website.publish({ channelId: channel.id });

    expect(published.changed).toBe(false);
    expect(published.publishedBy).toBe(`user-${org}`);

    const view = await shown(key);

    expect(view).toMatchObject({
      status: 'published',
      name: 'Gobi Tours',
      colours: { primary: '#9a3412', accent: '#0f766e' },
      email: 'hello@gobi.example',
      // An English headline left empty shows the Mongolian one.
      headline: { mn: 'Говь руу хамтдаа', en: 'Говь руу хамтдаа' },
      about: { mn: 'Бид говийн аялал хийдэг.', en: 'We run desert tours.' },
    });

    // The next draft waits; the version visitors see keeps its version key.
    await client.website.save({ channelId: channel.id, draft: { ...draft, name: 'Gobi Tours 2' } });
    expect((await shown(key)).version).toBe(view.version);
    expect((await shown(key)).name).toBe('Gobi Tours');

    // Discarding goes back to what visitors see.
    const discarded = await client.website.discard({ channelId: channel.id });

    expect(discarded).toMatchObject({ changed: false, draft: { name: 'Gobi Tours' } });
  });

  it('leaves a language the website does not offer empty, and its default first', async () => {
    const { client, channel, key, draft } = await websiteShop();

    await client.website.save({
      channelId: channel.id,
      draft: {
        ...draft,
        languages: ['en'],
        defaultLanguage: 'en',
        headline: { mn: 'Сайн', en: 'Hello' },
      },
    });
    await client.website.publish({ channelId: channel.id });

    expect(await shown(key)).toMatchObject({
      languages: ['en'],
      defaultLanguage: 'en',
      headline: { mn: '', en: 'Hello' },
      about: { mn: '', en: 'We run desert tours.' },
    });
    await expect(
      client.website.save({
        channelId: channel.id,
        draft: { ...draft, languages: ['en'], defaultLanguage: 'mn' },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('keeps markup as the words typed, and refuses unsafe or wrong values', async () => {
    const { client, channel, key, draft } = await websiteShop();
    const markup = '<script>alert(1)</script><img src=x onerror=alert(2)>';

    await client.website.save({
      channelId: channel.id,
      draft: { ...draft, about: { mn: markup, en: markup } },
    });
    await client.website.publish({ channelId: channel.id });
    // Stored and served as text: the website writes it escaped, as it writes every word.
    expect((await shown(key)).about.mn).toBe(markup);

    const wrong = [
      { colours: { primary: 'red', accent: '#000000' } },
      { colours: { primary: '#12345', accent: '#000000' } },
      { legal: { terms: 'javascript:alert(1)', privacy: '', booking: '' } },
      { legal: { terms: 'http://gobi.example/terms', privacy: '', booking: '' } },
      { legal: { terms: 'https://user:pass@gobi.example/terms', privacy: '', booking: '' } },
      { social: { ...draft.social, facebook: 'data:text/html,hi' } },
      { email: 'not an email' },
      { phone: '+976 <b>99</b>' },
      { name: '' },
      { name: 'Gobi\u0000Tours' },
      { languages: [] },
      { featuredTourIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
      { destinations: ['Gobi', 'Gobi'] },
    ];

    for (const change of wrong) {
      await expect(
        client.website.save({ channelId: channel.id, draft: { ...draft, ...change } }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
  });
});

describe('a website’s home page choices', () => {
  it('features only tours on sale on the channel, and drops one taken off sale', async () => {
    const { client, channel, key, tour, draft } = await websiteShop();
    const { tour: elsewhere } = await openDeparture(client);
    const choices = await client.website.choices({ channelId: channel.id });

    expect(choices.tours.map((one) => one.id)).toEqual([tour.id]);

    await expect(
      client.website.save({
        channelId: channel.id,
        draft: { ...draft, featuredTourIds: [elsewhere.id] },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.website.save({ channelId: channel.id, draft: { ...draft, destinations: ['Mars'] } }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await client.website.save({
      channelId: channel.id,
      draft: { ...draft, featuredTourIds: [tour.id], destinations: choices.destinations },
    });
    await client.website.publish({ channelId: channel.id });
    expect(await shown(key)).toMatchObject({
      featuredTourIds: [tour.id],
      destinations: choices.destinations,
    });

    // The portal's tour list takes the featured ids, for the home page in one call.
    const listed = await call(key, 'GET', `/tours?ids=${tour.id}`);

    expect(z.object({ total: z.int() }).parse(listed.body).total).toBe(1);

    const [listing] = await client.listings.list({ channelId: channel.id });

    await client.listings.remove({ id: listing?.id ?? '' });
    expect((await shown(key)).featuredTourIds).toEqual([]);

    // The member is told, by name, and may still save with it chosen; a new pick must be on sale.
    const website = await client.website.get({ channelId: channel.id });

    expect(website.offSale).toEqual([{ id: tour.id, name: tour.name }]);
    await expect(
      client.website.save({
        channelId: channel.id,
        draft: { ...website.draft, about: { mn: 'Шинэ', en: 'New' } },
      }),
    ).resolves.toMatchObject({ offSale: [{ id: tour.id }] });
    await expect(
      client.website.save({
        channelId: channel.id,
        draft: { ...website.draft, featuredTourIds: [tour.id, elsewhere.id] },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    // Taking it off the draft keeps the warning until the published copy drops it too.
    expect(
      (
        await client.website.save({
          channelId: channel.id,
          draft: { ...website.draft, featuredTourIds: [] },
        })
      ).offSale,
    ).toEqual([{ id: tour.id, name: tour.name }]);
    await client.website.publish({ channelId: channel.id });
    expect((await client.website.get({ channelId: channel.id })).offSale).toEqual([]);
  });
});

describe('a website’s pictures', () => {
  it('takes only the company’s own pictures, and shows a draft’s only through a preview', async () => {
    const { org, client, channel, key, draft } = await websiteShop();
    const [logo, hero] = [addFile(org), addFile(org)];
    const stranger = addFile(newOrg());
    const pdf = addFile(org, { contentType: 'application/pdf', name: 'terms.pdf' });

    // Another company's file and an unknown one are not there; a PDF is no picture.
    for (const { fileId, code } of [
      { fileId: stranger.id, code: 'NOT_FOUND' },
      { fileId: 'no-such-file', code: 'NOT_FOUND' },
      { fileId: pdf.id, code: 'CONFLICT' },
    ]) {
      await expect(
        client.website.save({ channelId: channel.id, draft: { ...draft, logoFileId: fileId } }),
      ).rejects.toMatchObject({ code });
    }

    await client.website.save({ channelId: channel.id, draft: { ...draft, logoFileId: logo.id } });
    await client.website.publish({ channelId: channel.id });
    await client.website.save({
      channelId: channel.id,
      draft: { ...draft, logoFileId: logo.id, heroFileId: hero.id },
    });

    const live = await shown(key);

    expect(live.hero).toBeNull();
    expect(live.logo).toMatch(
      new RegExp(`/public/images/website/${org}/${channel.id}/${logo.id}$`),
    );

    const opened = await openImage(live.logo ?? '');

    expect(opened.status).toBe(302);
    expect(opened.headers.get('location')).toBe(`https://files.test/${logo.id}`);
    expect(opened.headers.get('cache-control')).toBe('public, max-age=60');

    // The draft's hero: not public by its address, only with a live preview token.
    const heroPath = `${at.origin}/public/images/website/${org}/${channel.id}/${hero.id}`;

    expect((await openImage(heroPath)).status).toBe(404);

    const { token } = await client.website.preview({ channelId: channel.id });
    const previewed = await shown(key, token);
    const previewHero = await openImage(previewed.hero ?? '');

    expect(previewHero.status).toBe(302);
    expect(previewHero.headers.get('cache-control')).toBe('private, no-store');
    expect((await openImage(`${heroPath}?preview=not-a-real-token-at-all-123`)).status).toBe(404);
    // Another company's address for the same file shows nothing.
    expect(
      (await openImage(`${at.origin}/public/images/website/${newOrg()}/${channel.id}/${logo.id}`))
        .status,
    ).toBe(404);
  });
});

describe('a website preview link', () => {
  it('opens its channel’s draft on the website server only, until it lapses', async () => {
    const { org, client, channel, key, portalId, draft } = await websiteShop();
    const other = await channelOnPortal(org, client, 'Second website');

    await client.website.save({ channelId: channel.id, draft });

    const { token, expiresAt } = await client.website.preview({ channelId: channel.id });

    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(59 * 60_000);
    expect(await shown(key, token)).toMatchObject({ status: 'preview', name: 'Gobi Tours' });
    // The draft stays off the website itself.
    expect(await shown(key)).toMatchObject({ status: 'blank', name: 'Website' });

    // Another channel of the company, a browser's key, and a made-up token open nothing.
    expect((await viewOf(other.key, token)).status).toBe(404);
    expect((await viewOf(await browserToken(org, portalId), token)).status).toBe(403);
    expect((await viewOf(key, 'x'.repeat(43))).status).toBe(404);
    expect((await viewOf(key, 'bad token!')).status).toBe(400);

    await withOrg(org, (tx) =>
      tx
        .update(websitePreviews)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(websitePreviews.channelId, channel.id)),
    );
    expect((await viewOf(key, token)).status).toBe(404);
  });

  it('opens nothing of another company’s', async () => {
    const gobi = await websiteShop();
    const steppe = await shop();

    await gobi.client.website.save({ channelId: gobi.channel.id, draft: gobi.draft });

    const { token } = await gobi.client.website.preview({ channelId: gobi.channel.id });

    expect((await viewOf(steppe.key, token)).status).toBe(404);
    expect(await shown(steppe.key)).toMatchObject({ name: 'Website', status: 'blank' });
  });
});
