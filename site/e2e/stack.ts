import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type APIRequestContext, request } from '@playwright/test';
import type { Client } from '@tms/api';
import { z } from 'zod';
import { coreClient, pluginClient, unique } from '../../e2e/fixtures.ts';
import { OWNER } from '../../e2e/owner.ts';
import { GOBI_TOURS, STEPPE_TOURS, type TourSpec } from './catalogue.ts';
import { POSAPI_URL, startPosApi } from './posapi.ts';
import { publishTour } from './seed.ts';

// Core takes plain-http web addresses only for localhost and 127.0.0.1, so the two companies
// answer at http://localhost:4180 and http://127.0.0.1:4180: two hosts to the site and to core.
// Global setup: two synthetic companies, each its own erxes organisation with a website channel,
// a core portal and keys, and published tours; then the built site server in front of both.
// docs/site.md has the stack this needs.

const {
  CORE_DIR,
  E2E_BASE_URL,
  E2E_CORE_URL,
  E2E_DATA_URL,
  E2E_MAIL_LOG,
  E2E_PLUGIN_URL,
  SITE_E2E_PORT,
} = process.env;

export const CORE = E2E_CORE_URL ?? 'http://localhost:3410';
export const TMS = E2E_PLUGIN_URL ?? 'http://localhost:3409';

/** Core's web, where the office works in TMS. */
export const WEB = E2E_BASE_URL ?? 'http://localhost:3510';

export const SITE_PORT = Number(SITE_E2E_PORT ?? 4180);
export const OUT = resolve(import.meta.dirname, 'test-results/site');
export const SEED = resolve(OUT, 'seed.json');
export const LOG = resolve(OUT, 'site.log');

/** Where the isolated stack's mail catcher writes what core sends: sign-in codes among it. */
export const MAIL_LOG =
  E2E_MAIL_LOG ?? resolve(import.meta.dirname, '../../.scratch/e2e-stack/mail.log');

/** The secret the server seals cookies with this run, so a test can age a session. */
export const COOKIE_SECRET_FILE = resolve(OUT, 'cookie-secret');

/** The second company's owner: an organisation core's bootstrap script makes. */
export const STEPPE_OWNER = {
  subdomain: 'steppe-e2e',
  name: 'Steppe Trails E2E',
  email: 'owner@steppe-e2e.example.test',
  password: 'Steppe-owner-pass-1',
};

export const SeededCompany = z.object({
  id: z.string(),
  host: z.string(),
  name: z.string(),
  /** The website's sales channel, whose website the company publishes in TMS. */
  channelId: z.string(),
  /** Each tour's id, the catalogue's key for it, its names, and how it is priced. */
  tours: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      mn: z.string(),
      en: z.string(),
      pricingMode: z.enum(['per_person', 'per_group', 'on_request']),
    }),
  ),
  secretKey: z.string(),
  publishableKey: z.string(),
});

export type SeededCompany = z.infer<typeof SeededCompany>;

/** TMS's default hold, under which the seed's office bookings fill their full dates. */
const USUAL_HOLD_MINUTES = 30;

/** The payment account Gobi's website offers: core's test gateway, which charges nothing. */
export const TEST_GATEWAY = 'Test pay E2E';

/** The eBarimt config Gobi's website issues receipts through, at the PosAPI stand-in. */
export const TEST_EBARIMT = 'PosAPI stand-in E2E';

type WebsiteDraft = Awaited<ReturnType<Client['website']['get']>>['draft'];

/** What each company says on its website, as its owner publishes it in TMS › Settings › Website. */
const websiteOf = (id: string, name: string): Partial<WebsiteDraft> =>
  id === 'gobi'
    ? {
        name,
        languages: ['mn', 'en'],
        defaultLanguage: 'mn',
        headline: { mn: 'Говь руу хамтдаа', en: 'Into the Gobi together' },
        about: {
          mn: 'Бид 2010 оноос хойш говийн аялал зохион байгуулж байна.',
          en: 'A synthetic company that runs desert tours, for the website tests.',
        },
        colours: { primary: '#9a3412', accent: '#0f766e' },
        email: `hello@${id}.example.test`,
        phone: '+976 7000 0000',
        address: { mn: 'Улаанбаатар, Сүхбаатар дүүрэг', en: 'Sukhbaatar district, Ulaanbaatar' },
        social: {
          facebook: 'https://facebook.example.test/gobi',
          instagram: '',
          youtube: '',
          tiktok: '',
          x: '',
        },
        legal: { terms: 'https://gobi.example.test/terms', privacy: '', booking: '' },
      }
    : {
        name,
        languages: ['mn', 'en'],
        defaultLanguage: 'en',
        colours: { primary: '#1e3a8a', accent: '#fde047' },
        email: `hello@${id}.example.test`,
      };

/** The company's website, saved and published as its owner would in TMS. */
const publishWebsite = async (
  tms: Awaited<ReturnType<typeof pluginClient>>,
  channelId: string,
  own: Partial<WebsiteDraft>,
) => {
  const { draft } = await tms.website.get({ channelId });

  await tms.website.save({ channelId, draft: { ...draft, ...own } });
  await tms.website.publish({ channelId });
};

/** What each company's website takes: Gobi online payment and transfers, Steppe nothing. */
interface Takes {
  /** Core's test gateway and a synthetic bank account on the website's channel. */
  payments: boolean;
  /** How long held seats stay held (TMS settings), short to see them expire. */
  holdMinutes?: number;
  /** The traveller details the company needs before a trip (TMS settings). */
  details?: ('lastName' | 'documentNumber')[];
}

/** The website takes payments through core's test gateway and a synthetic bank account. */
const takePayments = async (context: APIRequestContext, channelId: string) => {
  const core = coreClient(context, CORE);
  const tms = await pluginClient(context, CORE, TMS);
  // The organisation lives on between runs: its test gateway and eBarimt config are made once.
  const { data } = await core.integrations.connections({ key: 'test' });
  const configs = (await core.ebarimt.configs()).data;

  const ebarimt =
    configs.find((config) => config.name === TEST_EBARIMT) ??
    (await core.ebarimt.createConfig({
      name: TEST_EBARIMT,
      posApiUrl: POSAPI_URL,
      companyName: 'Gobi Tours E2E',
      merchantTin: '10000000001',
      districtCode: '0101',
      posNo: '1',
      branchNo: '001',
      vatPercent: 10,
      cityTaxPercent: 0,
    }));

  const gateway =
    data.find((connection) => connection.name === TEST_GATEWAY) ??
    (await core.integrations.connect({ key: 'test', name: TEST_GATEWAY, keys: {} }));

  await tms.settings.setPayments({
    channelId,
    gatewayIds: [gateway.id],
    ebarimtId: ebarimt.id,
    bankTransfer: {
      offered: true,
      bankCode: '050000',
      accountNumber: '5000000001',
      recipient: 'Gobi Tours E2E',
    },
  });
};

export const signedIn = async (owner: { email: string; password: string }) => {
  const context = await request.newContext();

  await coreClient(context, CORE).auth.signIn(owner);

  return context;
};

/** Signs in as the second company's owner, making its organisation first if it isn't there. */
const steppeContext = async () => {
  try {
    return await signedIn(STEPPE_OWNER);
  } catch {
    if (!CORE_DIR || !E2E_DATA_URL) {
      throw new Error('Set CORE_DIR and E2E_DATA_URL so the second organisation can be made');
    }

    execFileSync(
      'pnpm',
      [
        '--filter',
        '@erxes/api',
        '--silent',
        'bootstrap',
        '--subdomain',
        STEPPE_OWNER.subdomain,
        '--name',
        STEPPE_OWNER.name,
        '--email',
        STEPPE_OWNER.email,
        '--password',
        STEPPE_OWNER.password,
      ],
      {
        cwd: CORE_DIR,
        // Keep plugin installation tenant-scoped even when the test bootstrap runs as the owner.
        env: { ...process.env, DATA_URL: E2E_DATA_URL, PLUGINS_AUTO_INSTALL: 'false' },
        stdio: 'ignore',
      },
    );

    const context = await signedIn(STEPPE_OWNER);
    await coreClient(context, CORE).plugins.install({ name: 'tms' });

    return context;
  }
};

/** A website channel on a new core portal at `host`, its keys, and two published tours. */
const seedCompany = async (
  context: APIRequestContext,
  { id, host, name }: { id: string; host: string; name: string },
  specs: TourSpec[],
  takes: Takes,
): Promise<SeededCompany> => {
  const core = coreClient(context, CORE);
  const tms = await pluginClient(context, CORE, TMS);
  const tag = unique();

  const channel = await tms.channels.create({
    name: `${name} website ${tag}`,
    kind: 'website',
    commissionPercent: 0,
    portalScopes: ['catalog:read', 'bookings:read', 'bookings:write', 'bookings:confirm'],
    portal: { kind: 'new', name: `${name} ${tag}`, origins: [`http://${host}`] },
  });

  const portalId = channel.portalId ?? '';

  const secret = await core.portals.createKey({
    id: portalId,
    name: 'Site server',
    kind: 'secret',
  });

  const browser = await core.portals.createKey({ id: portalId, name: 'Site', kind: 'publishable' });

  if (takes.payments) await takePayments(context, channel.id);

  // The organisation lives on between runs: its full dates are filled under the usual hold.
  if (takes.holdMinutes) await tms.settings.update({ holdMinutes: USUAL_HOLD_MINUTES });

  const tours = [];

  for (const spec of specs) tours.push(await publishTour(context, CORE, tms, channel.id, spec));

  // After the tours: the office bookings that fill their full dates keep the usual hold.
  if (takes.holdMinutes || takes.details) {
    await tms.settings.update({
      holdMinutes: takes.holdMinutes,
      confirmNeedsDetails: takes.details,
    });
  }

  await publishWebsite(tms, channel.id, websiteOf(id, name));

  return {
    id,
    host,
    name,
    channelId: channel.id,
    tours,
    secretKey: secret.secret,
    publishableKey: browser.key ?? '',
  };
};

// The test browsers all come from this machine; checkout tests name a visitor each through
// X-Forwarded-For, as a proxy in front of the site would, so TMS limits each test as one visitor.
const siteList = (companies: SeededCompany[]) => ({
  trustedProxies: ['loopback'],
  sites: companies.map((company, index) => ({
    id: company.id,
    origins: [`http://${company.host}`],
    coreUrl: CORE,
    tmsUrl: TMS,
    publishableKey: company.publishableKey,
    secretKeyEnv: `SITE_SECRET_${index}`,
  })),
});

const started = async (child: ChildProcess) => {
  for (let tries = 0; tries < 100; tries += 1) {
    if (child.exitCode !== null) throw new Error(`the site server stopped; see ${LOG}`);

    const up = await fetch(`http://127.0.0.1:${SITE_PORT}/health`).then(
      (answer) => answer.ok,
      () => false,
    );

    if (up) return;

    await new Promise((done) => {
      setTimeout(done, 200);
    });
  }

  throw new Error(`the site server did not start; see ${LOG}`);
};

export default async function globalSetup() {
  const posApi = await startPosApi();

  mkdirSync(OUT, { recursive: true });

  const companies = [
    await seedCompany(
      await signedIn(OWNER),
      {
        id: 'gobi',
        host: `localhost:${SITE_PORT}`,
        name: 'Gobi Tours',
      },
      GOBI_TOURS,
      { payments: true },
    ),
    await seedCompany(
      await steppeContext(),
      {
        id: 'steppe',
        host: `127.0.0.1:${SITE_PORT}`,
        name: 'Steppe Trails',
      },
      STEPPE_TOURS,
      { payments: false, holdMinutes: 1, details: ['lastName', 'documentNumber'] },
    ),
  ];

  writeFileSync(resolve(OUT, 'sites.json'), JSON.stringify(siteList(companies), null, 2));
  writeFileSync(SEED, JSON.stringify(companies, null, 2));

  const cookieSecret = randomBytes(32).toString('base64url');

  writeFileSync(COOKIE_SECRET_FILE, cookieSecret, { mode: 0o600 });

  const log = createWriteStream(LOG);

  const child = spawn(
    process.execPath,
    [resolve(import.meta.dirname, '../build/server/index.js')],
    {
      env: {
        ...process.env,
        PORT: String(SITE_PORT),
        SITE_CONFIG: resolve(OUT, 'sites.json'),
        LOG_LEVEL: 'debug',
        SITE_COOKIE_SECRET: cookieSecret,
        ...Object.fromEntries(
          companies.map((company, index) => [`SITE_SECRET_${index}`, company.secretKey]),
        ),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  await started(child);

  return () => {
    child.kill();
    posApi.close();
  };
}
