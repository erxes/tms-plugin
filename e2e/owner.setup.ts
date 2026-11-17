import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { coreClient, OWNER_STATE, test as setup } from './fixtures.ts';
import { OWNER } from './owner.ts';

// First-run setup on the fresh database, through the endpoint core's setup screen calls.
setup('the owner creates the organisation', async ({ request, baseURL }) => {
  const api = coreClient(request, baseURL);

  const { required } = await api.auth.setupStatus();

  // A rerun on the same database signs in as the owner it made before.
  if (required) await api.auth.setup(OWNER);
  else await api.auth.signIn({ email: OWNER.email, password: OWNER.password });

  await api.auth.onboarded({ language: 'mn' });

  // Tours speaks Mongolian, so the flows read its Mongolian words: web keeps the language
  // per browser, in local storage.
  const state = await request.storageState();
  const origin = new URL(baseURL ?? '').origin;
  const language = { name: 'erxes:ui:language', value: JSON.stringify('mn') };

  await mkdir(dirname(OWNER_STATE), { recursive: true });
  await writeFile(
    OWNER_STATE,
    JSON.stringify({ ...state, origins: [{ origin, localStorage: [language] }] }),
  );

  // The owner approves the scopes core didn't grant at install, as Settings asks.
  const { data } = await api.plugins.list();

  if (data.find((plugin) => plugin.name === 'tms')?.needsApproval) {
    await api.plugins.install({ name: 'tms' });
  }
});
