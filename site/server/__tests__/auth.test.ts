import { describe, expect, it } from 'vite-plus/test';
import { authStandIn, CODE } from './auth-stand-in.ts';
import { GOBI_HOST, sitesUnderTest, STEPPE_HOST } from './harness.ts';
import { type Answer, visit } from './stand-ins.ts';

// Signing in through core's codes, as a browser drives the site: the session's tokens ride only
// in a sealed, httpOnly cookie for one site, renew before they lapse, and end when core says so.

const core = authStandIn();
const { at } = sitesUnderTest(core.routes);

/** Core's tokens look like these in the stand-in; no page, address or cookie may carry one. */
const TOKENS = /\b(?:at|rt)_[\w-]{20,}/;

const sessionOf = (answer: Answer) =>
  answer.headers['set-cookie']?.find((line) => line.startsWith('tms_session=')) ?? '';

const cookie = (answer: Answer) => sessionOf(answer).split(';')[0] ?? '';

const post = (
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
  host = GOBI_HOST,
) => visit(at.direct, host, path, headers, new URLSearchParams(fields));

/** A new traveller signed up with core's code; their session's cookie, as the browser keeps it. */
const signedUp = async (next = '/en/tours') => {
  const value = `${crypto.randomUUID()}@example.mn`;
  const path = `/en/sign-up?${new URLSearchParams({ next })}`;

  await post(path, { intent: 'sign-up', kind: 'email', value, firstName: 'Saraa' });

  const done = await post(path, { intent: 'confirm', kind: 'email', value, code: CODE });

  return { done, cookie: cookie(done), value };
};

describe('signing in', () => {
  it('signs up with core’s code, and keeps the tokens in a sealed, httpOnly cookie only', async () => {
    const { done, cookie: session } = await signedUp();
    const page = await visit(at.direct, GOBI_HOST, '/en/tours', { cookie: session });

    expect(done.status).toBe(302);
    expect(done.headers.location).toBe('/en/tours');
    expect(sessionOf(done)).toMatch(/HttpOnly/);
    expect(sessionOf(done)).toMatch(/SameSite=Lax/);
    expect(session).not.toMatch(TOKENS);
    expect(page.text).toContain('Saraa');
    expect(page.text).not.toMatch(TOKENS);
    expect(page.headers['cache-control']).toBe('private, no-store');
  });

  it('refuses a wrong code and says so, signing no one in', async () => {
    const value = `${crypto.randomUUID()}@example.mn`;

    await post('/en/sign-up', { intent: 'sign-up', kind: 'email', value, firstName: 'Bat' });

    const wrong = await post('/en/sign-up', {
      intent: 'confirm',
      kind: 'email',
      value,
      code: '000000',
      firstName: 'Bat',
    });

    expect(wrong.status).toBe(200);
    expect(wrong.text).toContain('That code isn’t right');
    // The name typed stays, so the traveller types only the code again.
    expect(wrong.text).toContain('value="Bat"');
    expect(sessionOf(wrong)).toBe('');
  });

  it('sends the traveller back only to a page of this site', async () => {
    const away = await Promise.all(
      [
        'https://evil.example/en',
        '//evil.example/en',
        '/en/sign-in',
        '/mn/tours',
        'javascript:alert(1)',
      ].map(async (next) => (await signedUp(next)).done.headers.location),
    );

    expect(away).toEqual([
      '/en/account',
      '/en/account',
      '/en/account',
      '/en/account',
      '/en/account',
    ]);
  });
});

describe('a session', () => {
  it('renews once before it lapses, however many pages ask at once', async () => {
    core.state.expiresIn = 30;

    const { cookie: session } = await signedUp();

    core.state.expiresIn = 900;

    const before = core.state.refreshes;

    const pages = await Promise.all(
      Array.from({ length: 3 }, () =>
        visit(at.direct, GOBI_HOST, '/en/account', { cookie: session }),
      ),
    );

    expect(pages.map((page) => page.headers.location)).toEqual([undefined, undefined, undefined]);
    expect(core.state.refreshes - before).toBe(1);
    expect(pages.map((page) => page.status)).toEqual([200, 200, 200]);
    expect(pages.every((page) => sessionOf(page) !== '')).toBe(true);
    expect(pages[0]?.text).toContain('My bookings');
  });

  it('ends when core refuses it, and asks the traveller to sign in again', async () => {
    core.state.expiresIn = 30;

    const { cookie: session } = await signedUp();

    core.state.expiresIn = 900;

    for (const each of core.state.sessions) each.ended = true;

    const page = await visit(at.direct, GOBI_HOST, '/en/account/profile', { cookie: session });

    expect(page.status).toBe(302);
    expect(page.headers.location).toBe('/en/sign-in?next=%2Fen%2Faccount%2Fprofile&ended=1');
    expect(sessionOf(page)).toMatch(/Max-Age=0/);
  });

  it('a page that fails on TMS keeps the site’s menus and the traveller signed in', async () => {
    const { cookie: session } = await signedUp();

    core.state.bookingsDown = true;

    const page = await visit(at.direct, GOBI_HOST, '/en/account', { cookie: session });

    core.state.bookingsDown = false;

    expect(page.status).toBe(500);
    expect(page.text).toContain('This page could not load');
    expect(page.text).toContain('Try again');
    // The header still greets them, and the menus and footer stay.
    expect(page.text).toContain('Saraa');
    expect(page.text).toContain('href="/en/tours"');
    expect(page.text).toContain('<footer');
    // What went wrong stays in the server's log.
    expect(page.text).not.toContain('locked');
  });

  it('signs out at core and here', async () => {
    const { cookie: session } = await signedUp();
    const before = core.state.signOuts.length;

    const out = await post('/en/sign-out', {}, { cookie: session });

    expect(out.status).toBe(302);
    expect(out.headers.location).toBe('/en');
    expect(sessionOf(out)).toMatch(/Max-Age=0/);
    expect(core.state.signOuts.length - before).toBe(1);
  });

  it('opens on its own company’s site only', async () => {
    const { cookie: session } = await signedUp();
    const elsewhere = await visit(at.direct, STEPPE_HOST, '/en/account', { cookie: session });

    expect(elsewhere.status).toBe(200);
    expect(elsewhere.text).toContain('Your account');
    expect(elsewhere.text).not.toContain('Saraa');
  });

  it('keeps account pages for a signed-in traveller', async () => {
    const page = await visit(at.direct, GOBI_HOST, '/en/account/settings');

    expect(page.status).toBe(302);
    expect(page.headers.location).toBe('/en/sign-in?next=%2Fen%2Faccount%2Fsettings');
  });
});

describe('a receipt', () => {
  it('opens for its signed-in traveller only, sandboxed and never kept, and downloads on asking', async () => {
    const { cookie: session } = await signedUp();
    const path = '/en/account/bookings/B-1/receipts/r1';

    const shown = await visit(at.direct, GOBI_HOST, path, { cookie: session });
    const saved = await visit(at.direct, GOBI_HOST, `${path}?download=1`, { cookie: session });

    const other = await visit(at.direct, GOBI_HOST, '/en/account/bookings/B-1/receipts/r2', {
      cookie: session,
    });

    const signedOut = await visit(at.direct, GOBI_HOST, path);

    expect(shown.status).toBe(200);
    expect(shown.text).toContain('RECEIPT r1');
    expect(shown.headers['content-security-policy']).toMatch(/^sandbox; default-src 'none'/);
    // Signed-in pages are private already; the receipt says so too. Repeated, it means the same.
    expect(shown.headers['cache-control']).toMatch(/^private, no-store\b/);
    expect(shown.headers['content-disposition']).toBeUndefined();
    expect(saved.headers['content-disposition']).toBe('attachment; filename="receipt-B-1.html"');
    expect(other.status).toBe(404);
    expect(signedOut.status).toBe(302);
    expect(signedOut.headers.location).toMatch(/^\/en\/sign-in\?next=/);
  });
});
