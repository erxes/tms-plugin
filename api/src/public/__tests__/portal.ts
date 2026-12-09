import { afterAll, beforeAll } from 'vite-plus/test';
import type { ApiScope } from '#/db/schema/catalog.ts';
import type { Plan } from '#/public/caller.ts';
import { createApp } from '#/server.ts';
import { type Client, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';
import { fakeCoreTokens } from '#/test/session.ts';

const ALL_SCOPES: ApiScope[] = [
  'catalog:read',
  'bookings:read',
  'bookings:write',
  'bookings:confirm',
];

export interface Answer {
  status: number;
  body: Record<string, unknown>;
}

export const text = (value: unknown) => (typeof value === 'string' ? value : '');

type Signers = Awaited<ReturnType<typeof fakeCoreTokens>>;

let signers: Signers | undefined;

/** Core's token signers; `usePortalApi` sets them up once per file. */
export const tokens = () => {
  if (!signers) throw new Error('call usePortalApi() in this file first');

  return signers;
};

/**
 * A website channel on its core portal, letting the portal do `scopes`, and the token the
 * portal's server gets from core for one of its keys.
 */
export const channelOnPortal = async (
  org: string,
  client: Client,
  name: string,
  portalScopes = ALL_SCOPES,
) => {
  const channel = await client.channels.create({
    name,
    kind: 'website',
    commissionPercent: 5,
    portalScopes,
    portal: { kind: 'new', name, origins: [] },
  });

  const portalId = text(channel.portalId);

  return { channel, portalId, key: await tokens().portal(org, portalId) };
};

const send = async (
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<Answer> => {
  const response = await fetch(url, {
    method,
    headers: { ...headers, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const parsed: unknown = await response.json().catch(() => ({}));

  return {
    status: response.status,
    body: typeof parsed === 'object' && parsed !== null ? { ...parsed } : {},
  };
};

export const usePortalApi = () => {
  const plans = new Map<string, Plan>();
  const at = { origin: '', base: '' };
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;

  beforeAll(async () => {
    signers = await fakeCoreTokens();

    const app = createApp({
      planOf: async (orgId) =>
        plans.get(orgId) ?? { tier: 'pro', access: 'full', saas: false, bundles: [] },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });

    const address = server.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    at.origin = `http://127.0.0.1:${address.port}`;
    at.base = `${at.origin}/portal/v1`;
  });

  afterAll(() => {
    server.close();
  });

  /** The portal API, as the portal's server with its portal token (`key`). */
  const call = async (key: string, method: string, path: string, body?: unknown, token?: string) =>
    send(
      `${at.base}${path}`,
      method,
      token
        ? { 'x-portal-token': key, authorization: `Bearer ${token}` }
        : { 'x-portal-token': key },
      body,
    );

  /** The portal API as the signed-in traveller: their token with their portal's (`key`). */
  const asTraveller = async (
    { key, token }: { key: string; token: string },
    method: string,
    path: string,
    body?: unknown,
  ) =>
    send(
      `${at.base}${path}`,
      method,
      { 'x-portal-token': key, authorization: `Bearer ${token}` },
      body,
    );

  const book = async (key: string, departureId: string, seats = 2, token?: string) =>
    call(
      key,
      'POST',
      '/bookings',
      {
        departureId,
        contactName: 'Bat',
        contactEmail: 'Bat@Example.mn',
        notes: 'From the website',
        passengers: Array.from({ length: seats }, (_, n) => ({
          firstName: `Guest ${n}`,
          documentNumber: `PASS-${n}`,
          birthDate: '1990-01-01',
        })),
      },
      token,
    );

  return { at, plans, call, asTraveller, book };
};

export const shop = async (capacity = 10, allocation: number | null = null) => {
  const org = newOrg();
  const client = clientAs(org);
  const { tour, departure } = await openDeparture(client, capacity);
  const { channel, key, portalId } = await channelOnPortal(org, client, 'Website');

  await client.listings.save({ channelId: channel.id, tourId: tour.id, allocation });

  return { org, client, tour, departure, channel, key, portalId };
};

/** A company with a tour on sale on its website channel, and a draft written in both languages. */
export const websiteShop = async () => {
  const site = await shop();
  const { draft } = await site.client.website.get({ channelId: site.channel.id });

  return {
    ...site,
    draft: {
      ...draft,
      name: 'Gobi Tours',
      colours: { primary: '#9A3412', accent: '#0f766e' },
      headline: { mn: 'Говь руу хамтдаа', en: '' },
      about: { mn: 'Бид говийн аялал хийдэг.', en: 'We run desert tours.' },
      email: 'hello@gobi.example',
      legal: { terms: 'https://gobi.example/terms', privacy: '', booking: '' },
    },
  };
};
