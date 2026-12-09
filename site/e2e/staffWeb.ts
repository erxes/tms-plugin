import { type Browser, request } from '@playwright/test';
import { coreClient } from '../../e2e/fixtures.ts';
import { OWNER } from '../../e2e/owner.ts';
import { WEB } from './stack.ts';

// The office in core's web, signed in as Gobi's owner, in English: where staff decide a traveller's
// cancellation request on the booking.

export const officeBrowser = async (browser: Browser) => {
  const api = await request.newContext({ baseURL: WEB });

  await coreClient(api, WEB).auth.signIn({ email: OWNER.email, password: OWNER.password });

  const state = await api.storageState();
  const language = { name: 'erxes:ui:language', value: JSON.stringify('en') };

  await api.dispose();

  return browser.newContext({
    baseURL: WEB,
    storageState: { ...state, origins: [{ origin: WEB, localStorage: [language] }] },
  });
};
