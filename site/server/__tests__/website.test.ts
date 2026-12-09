import { afterEach, describe, expect, it } from 'vite-plus/test';
import { GOBI, GOBI_HOST, STEPPE_HOST, sitesUnderTest } from './harness.ts';
import { type Answer, visit } from './stand-ins.ts';

// Each company's website as it published it in TMS, and a member's preview of its draft: kept for
// that browser on that site only, never by a shared cache.

const { at, upstream } = sitesUnderTest();

const TOKEN = 'preview-token-of-the-gobi-member-0001';

const cookiesOf = (answer: Answer) => [answer.headers['set-cookie'] ?? []].flat();

/** The preview cookie a browser would send back, from the answer that set it. */
const previewCookie = (answer: Answer) =>
  cookiesOf(answer)
    .find((cookie) => cookie.startsWith('tms_preview='))
    ?.split(';')[0] ?? 'none';

const openPreview = async () => {
  const opened = await visit(at.direct, GOBI_HOST, `/site-preview?token=${TOKEN}`);

  return { opened, cookie: previewCookie(opened) };
};

afterEach(() => {
  delete GOBI.preview;
});

describe('the published website', () => {
  it('answers 503, never another company’s website, while TMS has not answered once', async () => {
    upstream().state.down = true;
    const answer = await visit(at.direct, STEPPE_HOST, '/en');

    upstream().state.down = false;

    expect(answer.status).toBe(503);
    expect(answer.headers['retry-after']).toBe('30');
    expect(answer.text).not.toContain('Gobi');
  });

  it('keeps the published version through TMS going down', async () => {
    await visit(at.direct, GOBI_HOST, '/mn');
    upstream().state.down = true;
    const answer = await visit(at.direct, GOBI_HOST, '/mn/tours');

    upstream().state.down = false;

    expect(answer.status).toBe(200);
    expect(answer.text).toContain('Gobi Tours LLC');
  });

  it('links the stylesheet by the website’s version, so a publish shows at once', async () => {
    const page = await visit(at.direct, GOBI_HOST, '/mn');

    expect(page.text).toContain(`href="/brand.css?v=${GOBI.website.version}"`);
  });
});

/** A `#rrggbb` colour's relative luminance, as WCAG counts it. */
const luminance = (colour: string) => {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((offset) => {
    const share = Number.parseInt(colour.slice(offset, offset + 2), 16) / 255;

    return share <= 0.039_28 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** The contrast of a stylesheet's `--{name}-fg` label on its `--{name}` fill. */
const labelContrast = (css: string, name: string) => {
  const hex = (token: string) => new RegExp(`--${token}:(#[0-9a-f]{6})`).exec(css)?.[1] ?? '';

  const [light = 0, dark = 0] = [hex(name), hex(`${name}-fg`)]
    .map(luminance)
    .toSorted((a, b) => b - a);

  return (light + 0.05) / (dark + 0.05);
};

describe('a member’s preview', () => {
  it('opens the draft for this browser only, and keeps the token out of the address', async () => {
    GOBI.preview = {
      token: TOKEN,
      draft: {
        version: 'v-draft',
        headline: { mn: 'Шинэ гарчиг', en: 'A new headline' },
        // A mid-tone the company picked: neither white nor near black reads on it at 4.5:1.
        colours: { primary: '#7c3aed', accent: '#2c8780' },
      },
    };

    const { opened, cookie } = await openPreview();

    expect([opened.status, opened.headers.location]).toEqual([303, '/mn']);
    expect(opened.headers['referrer-policy']).toBe('no-referrer');
    expect(opened.headers['cache-control']).toBe('no-store');
    expect(cookiesOf(opened).join()).toMatch(/tms_preview=[^;]+; Path=\/; HttpOnly; SameSite=Lax/);
    expect(cookie).not.toContain(TOKEN);

    const page = await visit(at.direct, GOBI_HOST, '/mn', { cookie });
    const css = await visit(at.direct, GOBI_HOST, '/brand.css?v=v-draft', { cookie });

    expect(page.headers['cache-control']).toBe('private, no-store');
    expect(page.text).toContain('Шинэ гарчиг');
    expect(page.text).toContain('Урьдчилан харж байна');
    expect(css.headers['cache-control']).toBe('private, no-store');
    expect(css.text).toContain('--brand:#7c3aed');
    expect(labelContrast(css.text, 'accent')).toBeGreaterThanOrEqual(4.5);
    expect(upstream().heard.at(-1)?.query).toBe(`?preview=${TOKEN}`);

    // Visitors, and the browser on another company's host, still see what was published.
    const visitor = await visit(at.direct, GOBI_HOST, '/mn');
    const elsewhere = await visit(at.direct, STEPPE_HOST, '/en', { cookie });
    const published = await visit(at.direct, GOBI_HOST, '/brand.css');

    expect(visitor.text).toContain('Говь руу хамт');
    expect(visitor.text).not.toContain('Шинэ гарчиг');
    expect(elsewhere.text).not.toContain('A new headline');
    expect(published.text).toContain('--brand:#b45309');
    expect(published.headers['cache-control']).toBe('public, max-age=300');
  });

  it('ends when TMS no longer opens the link, and the page shows what was published', async () => {
    GOBI.preview = { token: TOKEN, draft: { headline: { mn: 'Шинэ гарчиг', en: '' } } };
    const { cookie } = await openPreview();

    delete GOBI.preview;
    const page = await visit(at.direct, GOBI_HOST, '/mn', { cookie });

    expect(page.status).toBe(200);
    expect(page.text).toContain('Говь руу хамт');
    expect(page.text).not.toContain('Урьдчилан харж байна');
    expect(cookiesOf(page).join()).toContain(
      'tms_preview=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    );
  });

  it('refuses a link that has ended, or never was', async () => {
    for (const token of [TOKEN, 'short', '<script>alert(1)</script>']) {
      const answer = await visit(
        at.direct,
        GOBI_HOST,
        `/site-preview?token=${encodeURIComponent(token)}`,
      );

      expect(answer.status).toBe(410);
      expect(answer.headers['cache-control']).toBe('no-store');
      expect(cookiesOf(answer).join()).not.toContain('tms_preview=');
    }
  });

  it('ends on the visitor’s word, back to the home page', async () => {
    const answer = await visit(at.direct, GOBI_HOST, '/site-preview/end');

    expect([answer.status, answer.headers.location]).toEqual([303, '/']);
    expect(cookiesOf(answer).join()).toContain('Max-Age=0');
  });

  it('shows markup a member typed as text, never as markup', async () => {
    GOBI.preview = {
      token: TOKEN,
      draft: {
        name: '<img src=x onerror=alert(1)>',
        headline: { mn: '<script>alert("headline")</script>', en: '' },
        about: { mn: '</p><b>bold</b>', en: '' },
      },
    };
    const { cookie } = await openPreview();
    const page = await visit(at.direct, GOBI_HOST, '/mn', { cookie });

    expect(page.status).toBe(200);
    expect(page.text).toContain('&lt;script&gt;alert(&quot;headline&quot;)&lt;/script&gt;');
    expect(page.text).not.toContain('<script>alert("headline")</script>');
    expect(page.text).not.toContain('<img src=x onerror');
    expect(page.text).not.toContain('<b>bold</b>');
  });
});
