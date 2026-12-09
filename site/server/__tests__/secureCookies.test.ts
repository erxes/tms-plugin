import { describe, expect, it } from 'vite-plus/test';
import { checkoutStandIn } from './checkout-stand-in.ts';
import { GOBI_HOST, GOBI_TLS_HOST, sitesUnderTest } from './harness.ts';
import { type Answer, visit } from './stand-ins.ts';

// A site on https sits behind a proxy that ends TLS, so this server hears plain http. Its cookies
// are Secure all the same, because the site's origin says https; a site on http keeps them usable.

const tms = checkoutStandIn();
const { at } = sitesUnderTest(tms.routes);

const setCookie = (answer: Answer, name: string) =>
  answer.headers['set-cookie']?.find((line) => line.startsWith(`${name}=`)) ?? '';

const hold = (host: string) =>
  visit(
    at.direct,
    host,
    '/en/book/d1.data',
    {},
    { intent: 'hold', counts: { adults: 2, children: 0, infants: 0 } },
  );

const theme = (host: string) =>
  visit(at.direct, host, '/theme', {}, new URLSearchParams({ theme: 'dark', back: '/en' }));

describe('cookies on an https site behind a proxy', () => {
  it('keeps the checkout in a Secure cookie when the site’s address is https', async () => {
    const tls = setCookie(await hold(GOBI_TLS_HOST), 'tms_checkout');
    const plain = setCookie(await hold(GOBI_HOST), 'tms_checkout');

    expect(tls).toMatch(/; HttpOnly; SameSite=Lax; Secure$/);
    expect(plain).toMatch(/; HttpOnly; SameSite=Lax$/);
  });

  it('keeps the theme in a Secure cookie when the site’s address is https', async () => {
    const tls = setCookie(await theme(GOBI_TLS_HOST), 'theme');
    const plain = setCookie(await theme(GOBI_HOST), 'theme');

    expect(tls).toMatch(/; Secure$/);
    expect(plain).not.toMatch(/Secure/);
  });
});
