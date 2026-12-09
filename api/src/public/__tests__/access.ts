import { randomUUID } from 'node:crypto';
import { addCustomer } from '#/test/fake-core.ts';
import { channelOnPortal, shop, text, tokens, type Answer } from './portal.ts';

// A website's browser and a stranger's, on one channel: what the access tests share.

const SITE = 'https://tours.example.mn';

/** A portal call as a browser at the website (or an app, with `origin: null`) sends it. */
export const sender =
  (base: () => string) =>
  async (
    token: string,
    method: string,
    path: string,
    {
      body,
      key,
      customer,
      origin = SITE,
    }: { body?: unknown; key?: unknown; customer?: string; origin?: string | null } = {},
  ): Promise<Answer> => {
    const response = await fetch(`${base()}${path}`, {
      method,
      headers: {
        'x-portal-token': token,
        'content-type': 'application/json',
        ...(origin && { origin }),
        ...(typeof key === 'string' && { 'x-booking-key': key }),
        ...(customer && { authorization: `Bearer ${customer}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const parsed: unknown = await response.json().catch(() => ({}));

    return {
      status: response.status,
      body: typeof parsed === 'object' && parsed !== null ? { ...parsed } : {},
    };
  };

/** A publishable key's token, traded by a browser at the website. */
export const browserToken = (org: string, portalId: string, origin: string | null = SITE) =>
  tokens().portal(org, portalId, `browser-${randomUUID()}`, '15m', {
    kind: 'publishable',
    ...(origin && { origin }),
  });

/** A website with its server's token and a browser's, and a second website in the same company. */
export const sites = async () => {
  const site = await shop();
  const other = await channelOnPortal(site.org, site.client, 'Second website');

  await site.client.listings.save({ channelId: other.channel.id, tourId: site.tour.id });

  return {
    ...site,
    browser: await browserToken(site.org, site.portalId),
    other: { ...other, browser: await browserToken(site.org, other.portalId) },
  };
};

/** What a guest's browser sends to book, with passports and birth dates. */
export const guestOrder = (departureId: string, email = 'guest@example.mn') => ({
  departureId,
  contactName: 'Guest',
  contactEmail: email,
  passengers: [{ firstName: 'Saraa', documentNumber: 'PASS-1', birthDate: '1990-01-01' }],
  idempotencyKey: randomUUID(),
});

export const idOf = (answer: Answer) => text(answer.body.id);

export const keyOf = (answer: Answer) => text(answer.body.accessKey);

/** A traveller core knows, signed in on the portal: their customer id and token. */
export const signedIn = async (org: string, portalId: string, firstName = 'Traveller') => {
  const customer = addCustomer(org, { firstName, primaryEmail: `${randomUUID()}@example.mn` });

  return { id: customer.id, token: await tokens().customer(org, customer.id, portalId) };
};
