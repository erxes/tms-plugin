import { inspect } from 'node:util';
import { describe, expect, it } from 'vite-plus/test';
import { parseSiteConfig } from '../config.ts';

const SECRET = 'erxp_the_secret_value';
const COOKIE_SECRET = 'a-cookie-secret-of-at-least-32-characters';

const site = (overrides: Record<string, unknown> = {}) => ({
  id: 'gobi',
  origins: ['https://tours.gobi.example'],
  coreUrl: 'https://erxes.example',
  tmsUrl: 'https://tms.example',
  publishableKey: 'erxpk_gobi',
  secretKeyEnv: 'GOBI_SECRET',
  ...overrides,
});

const parse = (
  sites: unknown[],
  env: Record<string, string> = { GOBI_SECRET: SECRET, SITE_COOKIE_SECRET: COOKIE_SECRET },
) => parseSiteConfig(JSON.stringify({ sites }), env);

describe('the site list', () => {
  it('refuses to start without a long enough secret to seal checkout cookies', () => {
    expect(() => parse([site()], { GOBI_SECRET: SECRET })).toThrow(/SITE_COOKIE_SECRET/);
    expect(() => parse([site()], { GOBI_SECRET: SECRET, SITE_COOKIE_SECRET: 'short' })).toThrow(
      /SITE_COOKIE_SECRET/,
    );
  });

  it('listens on every address unless SITE_HOST names one, such as loopback', () => {
    expect(parse([site()]).host).toBeUndefined();
    expect(
      parse([site()], {
        GOBI_SECRET: SECRET,
        SITE_COOKIE_SECRET: COOKIE_SECRET,
        SITE_HOST: '127.0.0.1',
      }).host,
    ).toBe('127.0.0.1');
    expect(
      parse([site()], { GOBI_SECRET: SECRET, SITE_COOKIE_SECRET: COOKIE_SECRET, SITE_HOST: '::1' })
        .host,
    ).toBe('::1');
  });

  it('refuses to start on a SITE_HOST that is not an IP address', () => {
    expect(() =>
      parse([site()], {
        GOBI_SECRET: SECRET,
        SITE_COOKIE_SECRET: COOKIE_SECRET,
        SITE_HOST: 'tours.example',
      }),
    ).toThrow(/SITE_HOST/);
  });

  it('reads each site with its secret key from the environment', () => {
    const [gobi] = parse([site()]).sites;

    expect(gobi?.origins).toEqual(['https://tours.gobi.example']);
    expect(gobi?.secretKey.reveal()).toBe(SECRET);
  });

  it('never prints a secret key, in JSON, text or a log line', () => {
    const config = parse([site()]);

    expect(JSON.stringify(config)).not.toContain(SECRET);
    expect(inspect(config, { depth: 10 })).not.toContain(SECRET);
    expect(JSON.stringify(config)).not.toContain(COOKIE_SECRET);
    expect(inspect(config, { depth: 10 })).not.toContain(COOKIE_SECRET);
    expect(String(config.sites[0]?.secretKey)).toBe('[secret]');
  });

  it('refuses a site whose secret key is missing or not a secret key', () => {
    expect(() => parse([site()], { SITE_COOKIE_SECRET: COOKIE_SECRET })).toThrow(/set GOBI_SECRET/);
    expect(() =>
      parse([site()], { GOBI_SECRET: 'erxpk_publishable', SITE_COOKIE_SECRET: COOKIE_SECRET }),
    ).toThrow(/set GOBI_SECRET/);
  });

  it('refuses a host that two companies claim', () => {
    expect(() =>
      parse([
        site(),
        site({
          id: 'steppe',
          secretKeyEnv: 'GOBI_SECRET',
          origins: ['http://tours.gobi.example:443'],
        }),
        site({ id: 'other', secretKeyEnv: 'GOBI_SECRET', origins: ['https://tours.gobi.example'] }),
      ]),
    ).toThrow(/tours\.gobi\.example is both gobi’s and other’s/);
  });

  it('refuses an origin with a path', () => {
    expect(() => parse([site({ origins: ['https://tours.gobi.example/mn'] })])).toThrow(/no path/);
  });

  it('refuses a name, colours or languages in the list: the company sets those in TMS', () => {
    for (const own of [
      { brand: { name: 'Gobi', colours: { primary: '#b45309', accent: '#0f766e' } } },
      { languages: ['en'] },
      { defaultLanguage: 'en' },
    ]) {
      expect(() => parse([site(own)])).toThrow(/Unrecognized key/);
    }
  });

  it('refuses a secret key written into the list instead of a variable’s name', () => {
    expect(() => parse([site({ secretKeyEnv: SECRET })])).toThrow(/secretKeyEnv/);
  });
});
