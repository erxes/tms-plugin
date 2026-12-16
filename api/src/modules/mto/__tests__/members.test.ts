import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { fakeMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  config.mtoUrls = null;
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

const linked = async () => {
  const orgId = newOrg();
  const mto = await fakeMto();
  const client = clientAs(orgId);

  servers.push(mto);
  await client.mto.connect({ code: mto.code });

  return { orgId, client, mto };
};

const pdf = () => new File(['%PDF-1.7'], 'Гэрчилгээ.pdf', { type: 'application/pdf' });

describe("MTO members' pages", () => {
  it("answers MTO's registration page in the asked language, asked with the saved code", async () => {
    const { client, mto } = await linked();

    const page = await client.mto.registration({ language: 'en' });

    expect(page.registration).toMatchObject({ id: 'registration-1', status: 'draft' });
    expect(page.review).toBeNull();
    expect(page.form?.tabs[0]?.title).toBe('General (en)');
    expect(page.fee).toEqual({ joining: 300_000, annual: 400_000, oneTime: false });
    expect(mto.calls().at(-1)).toBe('GET /registration');
    expect(mto.received.at(-1)?.query.get('language')).toBe('en');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);

    await client.mto.registration();

    expect(mto.received.at(-1)?.query.get('language')).toBe('mn');
  });

  it('sends a draft once; MTO refuses it again as a conflict', async () => {
    const { client, mto } = await linked();
    const sent = { answers: { companyPhone: '99112233' }, branchIds: ['branch-1'] };

    await expect(client.mto.submitRegistration(sent)).resolves.toEqual({
      registration: { id: 'registration-1', status: 'submitted' },
    });
    expect(mto.calls().at(-1)).toBe('PATCH /registration');
    expect(mto.received.at(-1)?.body).toEqual(sent);
    expect((await client.mto.registration()).review).toMatchObject({ status: 'admin_pending' });

    await expect(client.mto.submitRegistration(sent)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Already submitted',
    });
  });

  it('sends the renewal only while MTO says it is due', async () => {
    const { client, mto } = await linked();

    await expect(client.mto.submitRenewal({ answers: {} })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    mto.state.renewalDue = true;

    expect((await client.mto.registration()).renewalForm?.tabs).toHaveLength(1);
    await expect(client.mto.submitRenewal({ answers: { staff: 3 } })).resolves.toMatchObject({
      registration: { id: 'registration-1' },
    });
    expect(mto.calls().at(-1)).toBe('PUT /registration/renewal');
    expect(mto.state.renewalAnswers).toEqual({ staff: 3 });
  });

  it("uploads a file's bytes with its name and type, and refuses one over 5 MB", async () => {
    const { client, mto } = await linked();

    const file = await client.mto.uploadFile({ file: pdf() });

    expect(file.name).toBe('Гэрчилгээ.pdf');
    expect(file.key).toMatch(/^\/core\/v1\/files\/.+\/download$/);

    const sent = mto.received.at(-1);

    expect(sent?.headers['content-type']).toBe('application/pdf');
    expect(sent?.headers['x-mto-filename']).toBe(encodeURIComponent('Гэрчилгээ.pdf'));
    expect(String(sent?.body)).toBe('%PDF-1.7');

    const before = mto.received.length;

    const large = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.pdf', {
      type: 'application/pdf',
    });

    await expect(client.mto.uploadFile({ file: large })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(mto.received).toHaveLength(before);
  });

  it('starts the registration in the workspace when the company has none', async () => {
    const { client, mto } = await linked();

    mto.state.registered = false;

    const page = await client.mto.startRegistration({ language: 'en' });

    expect(page.registration).toMatchObject({ id: 'registration-1', status: 'draft' });
    expect(mto.calls().at(-1)).toBe('POST /registration');
    expect(mto.received.at(-1)?.query.get('language')).toBe('en');
    await expect(client.mto.registration()).resolves.toMatchObject({
      registration: { status: 'draft' },
    });
  });

  it('refuses before calling MTO when the organisation has no link', async () => {
    await expect(clientAs(newOrg()).mto.registration()).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });
  });

  it("maps MTO's refusals", async () => {
    const { client, mto } = await linked();

    mto.state.registered = false;
    await expect(client.mto.registration()).rejects.toMatchObject({
      code: 'NO_REGISTRATION',
      message: 'Your company has no MTO registration yet: start it here',
    });

    mto.state.registered = true;
    await expect(
      client.mto.submitRegistration({ answers: {}, branchIds: ['a', 'b', 'c'] }),
    ).resolves.toMatchObject({ registration: { status: 'submitted' } });

    mto.state.status = 'issued';
    await expect(client.mto.registration()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });

    mto.state.status = 'disconnected';
    await expect(client.mto.registration()).rejects.toMatchObject({ code: 'INVALID_CODE' });

    mto.state.status = 'connected';
    mto.state.down = true;
    await expect(client.mto.registration()).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'DOWN' },
    });

    await mto.close();
    await expect(client.mto.registration()).rejects.toMatchObject({ code: 'MTO_UNREACHABLE' });
  });

  it('refuses an MTO address MTO_URLS does not list, before calling it', async () => {
    const { client, mto } = await linked();
    const before = mto.received.length;

    config.mtoUrls = ['https://mto.erxes.io/api'];

    await expect(client.mto.registration()).rejects.toMatchObject({ code: 'UNTRUSTED_NETWORK' });
    await expect(client.mto.uploadFile({ file: pdf() })).rejects.toMatchObject({
      code: 'UNTRUSTED_NETWORK',
    });
    expect(mto.received).toHaveLength(before);
  });

  it('needs the MTO registration permission, which settings alone do not give', async () => {
    const { orgId, mto } = await linked();
    const before = mto.received.length;

    const settings = clientAs(
      orgId,
      ALL.filter((action) => action !== PERMISSIONS.mtoRegister),
    );

    await expect(settings.mto.registration()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(settings.mto.submitRegistration({ answers: {} })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(settings.mto.myJobs()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mto.received).toHaveLength(before);

    const registrar = clientAs(orgId, [PERMISSIONS.mtoRegister]);

    await expect(registrar.mto.registration()).resolves.toMatchObject({
      registration: { status: 'draft' },
    });
    await expect(registrar.mto.get()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it("does not show another organisation's registration", async () => {
    await linked();

    await expect(clientAs(newOrg()).mto.registration()).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });
  });
});
