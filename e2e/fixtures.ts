import { AxeBuilder } from '@axe-core/playwright';
import { CORE_API_PREFIX, coreContract } from '@erxes/core-contract';
import type { Client } from '@tms/api';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';

export const OWNER_STATE = resolve(import.meta.dirname, 'test-results/.auth/owner.json');

/** What playwright.config.ts sets for every project: where this host reaches the plugin. */
export interface StackOptions {
  pluginURL: string;
}

/** A suffix that keeps records from parallel tests (and reruns) apart. */
export const unique = () => randomBytes(3).toString('hex');

/** Playwright's request context as `fetch`, so calls share the page's session cookie. */
const fetchWith =
  (request: APIRequestContext, headers: Record<string, string>) =>
  async (url: string, init: { method: string; headers: Headers; body?: ArrayBuffer }) => {
    const response = await request.fetch(url, {
      method: init.method,
      headers: { ...Object.fromEntries(init.headers), ...headers },
      data: init.body ? Buffer.from(init.body) : undefined,
    });

    // A 204 must have no body at all, not an empty one.
    const body = await response.text();

    return new Response(body || null, { status: response.status(), headers: response.headers() });
  };

/**
 * Core's typed client. Writes carry the header browsers send, which core's CSRF check reads.
 */
export const coreClient = (request: APIRequestContext, baseURL: string | undefined) => {
  const send = fetchWith(request, { 'sec-fetch-site': 'same-origin' });

  const client: ContractRouterClient<typeof coreContract> = createORPCClient(
    new OpenAPILink(coreContract, {
      url: `${baseURL ?? ''}${CORE_API_PREFIX}`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.body ? await call.arrayBuffer() : undefined,
        }),
    }),
  );

  return client;
};

/**
 * The plugin's typed client as the signed-in member: core issues the session token,
 * as it does for the plugin's UI.
 */
export const pluginClient = async (
  request: APIRequestContext,
  baseURL: string | undefined,
  pluginURL: string,
) => {
  const { token } = await coreClient(request, baseURL).plugins.session({ name: 'tms' });
  const send = fetchWith(request, { authorization: `Bearer ${token}` });

  const client: Client = createORPCClient(
    new RPCLink({
      url: `${pluginURL}/api/rpc`,
      fetch: async (call) =>
        send(call.url, {
          method: call.method,
          headers: call.headers,
          body: call.method === 'GET' ? undefined : await call.arrayBuffer(),
        }),
    }),
  );

  return client;
};

/**
 * Fails on serious or critical axe violations on the page as it is now, listing
 * each rule with the elements that break it.
 */
export const expectAccessible = async (page: Page) => {
  // Lists swap in their saved-view tabs once those load, and the old tab fades out
  // pulled out of the layout (erxes-ui's ViewBar), which axe reads against :root.
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(
    () => !document.querySelector('[aria-current="page"][style*="position: absolute"]'),
  );
  // Colours are checked at rest; spinners and pulses loop forever, so only
  // animations that end are waited for.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getTiming().iterations === Infinity,
      ),
  );

  // A frame sandboxed without scripts (core's receipt preview) can't run axe: it would wait for it
  // until the test times out. Its page is core's to check.
  const { violations } = await new AxeBuilder({ page })
    .exclude('iframe[sandbox]:not([sandbox~="allow-scripts"])')
    .analyze();

  const blocking = violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}): ${violation.help}\n${violation.nodes
          .map((node) => `  ${node.target.join(' ')}\n    ${node.html.slice(0, 200)}`)
          .join('\n')}`,
    );

  expect(blocking, `axe on ${page.url()}`).toEqual([]);
};

export const test = base.extend<
  { api: ReturnType<typeof coreClient>; tms: Client; errors: string[] },
  StackOptions
>({
  pluginURL: ['http://localhost:3399', { option: true, scope: 'worker' }],
  api: async ({ page, baseURL }, use) => {
    await use(coreClient(page.request, baseURL));
  },
  tms: async ({ page, baseURL, pluginURL }, use) => {
    await use(await pluginClient(page.request, baseURL, pluginURL));
  },
  // What went wrong in the page: uncaught errors, console errors and warnings, failed requests
  // and answers of 400 or more. Every spec that ends with any fails; one that expects a refusal
  // takes it off with `expectRefused`.
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];

      page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
      page.on('console', (message) => {
        // The browser logs every answer of 400 or more; the response handler names them.
        if (message.text().startsWith('Failed to load resource')) return;

        if (message.type() === 'error' || message.type() === 'warning') {
          errors.push(`console ${message.type()}: ${message.text()}`);
        }
      });
      page.on('requestfailed', (request) => {
        // Leaving a page cancels what it was still loading.
        if (request.failure()?.errorText === 'net::ERR_ABORTED') return;

        errors.push(`failed: ${request.method()} ${request.url()} ${request.failure()?.errorText}`);
      });
      page.on('response', (response) => {
        if (response.status() >= 400) {
          errors.push(`${response.status()}: ${response.request().method()} ${response.url()}`);
        }
      });
      await use(errors);
      expect(errors, 'errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

/** The page's errors are exactly answers of `status`, the refusal the spec expects; clears them. */
export const expectRefused = (errors: string[], status: number) => {
  expect(errors.length).toBeGreaterThan(0);
  expect(errors.filter((error) => !error.startsWith(`${status}: `))).toEqual([]);
  errors.splice(0);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * The organisation's settings as this page reads them: the stored ones with `changes`, answered
 * after `delay` ms. Specs run side by side, so they don't write the one settings row.
 * The browser's `tms` host is the stack's network name, so the read goes to `pluginURL`.
 */
export const seeSettings = (
  page: Page,
  pluginURL: string,
  changes: Record<string, unknown>,
  delay = 0,
) =>
  page.route('**/api/rpc/settings/get**', async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const response = await route.fetch({ url: `${pluginURL}${pathname}${search}` });
    const body: unknown = await response.json();

    await new Promise((done) => {
      setTimeout(done, delay);
    });

    if (!isRecord(body) || !isRecord(body.json)) throw new Error('settings.get answered no row');

    await route.fulfill({ response, json: { ...body, json: { ...body.json, ...changes } } });
  });

export { expect };
