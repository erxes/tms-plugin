import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { FORM_SESSION_SECONDS, fakeMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  config.mtoUrls = null;
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

/** An organisation linked to a fake MTO. */
const linked = async () => {
  const orgId = newOrg();
  const mto = await fakeMto();
  const client = clientAs(orgId);

  servers.push(mto);
  await client.mto.connect({ code: mto.code });

  return { orgId, client, mto };
};

describe('MTO registration form', () => {
  it("answers MTO's form address, asked with the saved code", async () => {
    const { client, mto } = await linked();

    const session = await client.mto.formSession();

    expect(session.url).toMatch(/^https:\/\/www\.mto\.example\/embed\/registration#session=.+/);
    expect(session.expiresIn).toBe(FORM_SESSION_SECONDS);
    expect(mto.calls().at(-1)).toBe('POST /form-session');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);
    expect(mto.received.at(-1)?.body).toEqual({ page: 'registration' });

    const again = await client.mto.formSession();

    expect(again.url).not.toBe(session.url);
  });

  it("opens a members' page only once MTO answers the membership is active", async () => {
    const { client, mto } = await linked();

    await expect(client.mto.formSession({ page: 'guides' })).rejects.toMatchObject({
      code: 'NOT_A_MEMBER',
      message: 'This page opens once your MTO membership is active',
    });
    expect(mto.received.at(-1)?.body).toEqual({ page: 'guides' });

    const registration = await client.mto.formSession({ page: 'registration' });

    expect(registration.url).toMatch(/\/embed\/registration#session=/);

    mto.state.membershipStatus = 'active';

    const news = await client.mto.formSession({ page: 'news' });

    expect(news.url).toMatch(/^https:\/\/www\.mto\.example\/embed\/news#session=.+/);
    expect(news.expiresIn).toBe(FORM_SESSION_SECONDS);
  });

  it('accepts http only for this computer', async () => {
    const { client, mto } = await linked();

    mto.state.websiteUrl = 'http://localhost:3000';

    const local = await client.mto.formSession();

    expect(local.url).toMatch(/^http:\/\/localhost:3000\/embed\/registration#/);

    mto.state.websiteUrl = 'http://mto.example';

    await expect(client.mto.formSession()).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'BAD_ANSWER' },
    });
  });

  it('refuses before calling MTO when the organisation has no link', async () => {
    await expect(clientAs(newOrg()).mto.formSession()).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });
  });

  it("maps MTO's refusals", async () => {
    const { client, mto } = await linked();

    mto.state.registered = false;
    await expect(client.mto.formSession()).rejects.toMatchObject({
      code: 'NO_REGISTRATION',
      message: 'Register your company on the MTO website first',
    });

    mto.state.registered = true;
    mto.state.websiteUrl = null;
    await expect(client.mto.formSession()).rejects.toMatchObject({ code: 'WEBSITE_NOT_SET' });

    mto.state.websiteUrl = 'https://www.mto.example';
    mto.state.status = 'issued';
    await expect(client.mto.formSession()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });

    mto.state.status = 'disconnected';
    await expect(client.mto.formSession()).rejects.toMatchObject({ code: 'INVALID_CODE' });

    mto.state.status = 'connected';
    mto.state.down = true;
    await expect(client.mto.formSession()).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'DOWN' },
    });

    await mto.close();
    await expect(client.mto.formSession()).rejects.toMatchObject({ code: 'MTO_UNREACHABLE' });
  });

  it('refuses an MTO address MTO_URLS does not list, before calling it', async () => {
    const { client, mto } = await linked();
    const before = mto.received.length;

    config.mtoUrls = ['https://mto.erxes.io/api'];

    await expect(client.mto.formSession()).rejects.toMatchObject({ code: 'UNTRUSTED_NETWORK' });
    expect(mto.received).toHaveLength(before);
  });

  it('needs the MTO registration permission, which settings alone do not give', async () => {
    const { orgId, mto } = await linked();
    const before = mto.received.length;

    const settings = clientAs(
      orgId,
      ALL.filter((action) => action !== PERMISSIONS.mtoRegister),
    );

    await expect(settings.mto.formSession()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mto.received).toHaveLength(before);

    const registrar = clientAs(orgId, [PERMISSIONS.mtoRegister]);

    await expect(registrar.mto.formSession()).resolves.toMatchObject({
      expiresIn: FORM_SESSION_SECONDS,
    });
    await expect(registrar.mto.get()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
