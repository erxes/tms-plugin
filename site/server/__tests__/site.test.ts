import { describe, expect, it } from 'vite-plus/test';
import { GOBI, GOBI_HOST, SECRETS, STEPPE, STEPPE_HOST, sitesUnderTest } from './harness.ts';
import { type Answer, visit } from './stand-ins.ts';

const { at, upstream } = sitesUnderTest();

const shows = (answer: Answer, ...words: string[]) => {
  for (const word of words) expect(answer.text).toContain(word);
};

const hides = (answer: Answer, ...words: string[]) => {
  for (const word of words) expect(answer.text).not.toContain(word);
};

describe('each company on its own host', () => {
  it('renders the company’s name, words and tours on the server, and no other’s', async () => {
    const gobi = await visit(at.direct, GOBI_HOST, '/mn');
    const steppe = await visit(at.direct, STEPPE_HOST, '/en');

    expect(gobi.status).toBe(200);
    expect(gobi.text).toMatch(/<html lang="mn"/);
    shows(gobi, 'Gobi Tours LLC', 'Говь руу хамт', 'Gobi dunes', 'Аялал үзэх');
    hides(gobi, 'Steppe Trails', 'Steppe riding');

    expect(steppe.status).toBe(200);
    shows(steppe, 'Steppe Trails', 'Steppe riding', 'Browse tours');
    hides(steppe, 'Gobi Tours LLC', 'Gobi dunes');
  });

  it('serves each company’s colours from its own stylesheet', async () => {
    const gobi = await visit(at.direct, GOBI_HOST, '/brand.css');
    const steppe = await visit(at.direct, STEPPE_HOST, '/brand.css');

    expect(gobi.headers['content-type']).toMatch(/^text\/css/);
    shows(gobi, '--brand:#b45309', '--accent:#0f766e');
    shows(steppe, '--brand:#1d4ed8', '--accent:#facc15', '--accent-fg:#111827');
  });

  it('answers 421 with nothing of any company to a host no site names', async () => {
    for (const host of ['evil.example', '127.0.0.1', 'gobi.localhost', 'gobi.localhost:4101']) {
      const answer = await visit(at.direct, host, '/mn');

      expect(answer.status).toBe(421);
      expect(answer.text).toBe('Unknown site');
    }
  });

  it('never lets X-Forwarded-Host pick a company, even behind a trusted proxy', async () => {
    const forged = await visit(at.proxied, 'evil.example', '/en', {
      'x-forwarded-host': GOBI_HOST,
    });

    const other = await visit(at.proxied, STEPPE_HOST, '/en', { 'x-forwarded-host': GOBI_HOST });

    expect(forged.status).toBe(421);
    shows(other, 'Steppe Trails');
    hides(other, 'Gobi Tours LLC');
  });
});

describe('secrets', () => {
  it('never sends a secret key or a portal token to the browser', async () => {
    upstream().state.down = true;
    const failing = await visit(at.direct, GOBI_HOST, '/mn/tours');

    upstream().state.down = false;

    const answers = [
      failing,
      ...(await Promise.all(
        [
          [GOBI_HOST, '/mn'],
          [GOBI_HOST, '/en/tours'],
          [GOBI_HOST, '/brand.css'],
          [GOBI_HOST, '/'],
          [GOBI_HOST, '/mn/no-such-page'],
          [STEPPE_HOST, '/en'],
          [STEPPE_HOST, '/mn'],
          ['evil.example', '/'],
        ].map(([host = '', path = '']) => visit(at.direct, host, path)),
      )),
    ];

    for (const answer of answers) {
      const sent = `${answer.text}\n${JSON.stringify(answer.headers)}`;

      for (const secret of SECRETS) expect(sent).not.toContain(secret);
    }
  });

  it('asks TMS once for the catalogue while its answer is kept', async () => {
    await visit(at.direct, STEPPE_HOST, '/en/destinations');

    const before = askedFacets();

    await visit(at.direct, STEPPE_HOST, '/en/destinations');

    expect(askedFacets()).toBe(before);
  });

  it('trades each company’s secret key at core once, and reuses its token', async () => {
    await visit(at.direct, GOBI_HOST, '/mn');
    await visit(at.direct, GOBI_HOST, '/en');
    await visit(at.proxied, STEPPE_HOST, '/en');

    expect(upstream().trades.filter((key) => key === GOBI.secretKey)).toHaveLength(1);
    expect(upstream().trades.filter((key) => key === STEPPE.secretKey)).toHaveLength(1);
  });
});

const lastHeard = () => upstream().heard.at(-1);

const askedFacets = () =>
  upstream().heard.filter((call) => call.path === '/portal/v1/tours/facets').length;

describe('the visitor’s address, which TMS limits by', () => {
  it('is the connection’s, whatever the visitor claims', async () => {
    await visit(at.direct, GOBI_HOST, '/mn', {
      'x-visitor-ip': '6.6.6.6',
      'x-forwarded-for': '7.7.7.7',
    });

    expect(lastHeard()).toMatchObject({ token: GOBI.token, visitor: '127.0.0.1' });
  });

  it('comes from X-Forwarded-For only through a configured proxy', async () => {
    await visit(at.proxied, GOBI_HOST, '/mn', {
      'x-visitor-ip': '6.6.6.6',
      'x-forwarded-for': '198.51.100.7, 203.0.113.9',
    });

    expect(lastHeard()).toMatchObject({ visitor: '203.0.113.9' });
  });
});

describe('languages and pages', () => {
  it('sends the bare address to the visitor’s language, if the site offers it', async () => {
    const english = await visit(at.direct, GOBI_HOST, '/', { 'accept-language': 'en-GB,en;q=0.9' });
    const other = await visit(at.direct, GOBI_HOST, '/', { 'accept-language': 'de' });
    const steppe = await visit(at.direct, STEPPE_HOST, '/', { 'accept-language': 'mn' });

    expect([english.status, english.headers.location]).toEqual([302, '/en']);
    expect(other.headers.location).toBe('/mn');
    expect(steppe.headers.location).toBe('/en');
  });

  it('sends a language the site doesn’t offer to the same page in its own', async () => {
    const answer = await visit(at.direct, STEPPE_HOST, '/mn/tours');

    expect([answer.status, answer.headers.location]).toEqual([302, '/en/tours']);
  });

  it('links each page to itself in the site’s other languages', async () => {
    const page = await visit(at.direct, GOBI_HOST, '/en/tours');

    expect(page.status).toBe(200);
    shows(page, `href="http://${GOBI_HOST}/mn/tours"`, `hrefLang="mn"`, 'Tours · Gobi Tours LLC');
  });

  it('answers an unknown page 404 in the site’s words', async () => {
    const answer = await visit(at.direct, GOBI_HOST, '/mn/no-such-page');

    expect(answer.status).toBe(404);
    shows(answer, 'Хуудас олдсонгүй');
  });

  it('still renders the page when TMS is down, and says the tours could not load', async () => {
    upstream().state.down = true;
    // An address no one asked for yet: the catalogue's answers are kept for 20 seconds.
    const answer = await visit(at.direct, GOBI_HOST, '/en/tours?search=quiet');

    upstream().state.down = false;

    expect(answer.status).toBe(200);
    shows(answer, 'The tours could not load', 'Try again in a moment.');
  });

  it('runs only scripts carrying the response’s nonce', async () => {
    const page = await visit(at.direct, GOBI_HOST, '/mn');
    const policy = String(page.headers['content-security-policy']);
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1] ?? 'missing';

    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(page.text).toContain(`nonce="${nonce}"`);
    expect(page.text).not.toMatch(/<script(?![^>]*nonce=)(?![^>]*src=)[^>]*>/);
    expect(page.text).not.toMatch(/<style/);
  });
});
