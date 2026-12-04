import { afterEach, describe, expect, it } from 'vite-plus/test';
import { MTO_INTEGRATION, MTO_PUSH_JOB } from '#/core.ts';
import { runCronJob, serveApi } from '#/test/core-http.ts';
import { fakeMto } from '#/test/fake-mto.ts';
import { integrationOf } from '#/test/fake-vault.ts';
import { type Client, clientAs, daysFromNow, newOrg, openDeparture } from '#/test/helpers.ts';

serveApi();

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

const started = async () => {
  const orgId = newOrg();
  const mto = await fakeMto();
  const client = clientAs(orgId);
  // Today, so the departure starts in the month MTO is sent last.
  const { departure } = await openDeparture(client, 20, 0);

  servers.push(mto);

  return { orgId, client, mto, departure };
};

const thisMonth = () => daysFromNow(0).slice(0, 7);

const book = async (client: Client, departureId: string, nationalities: string[]) =>
  client.bookings.create({
    departureId,
    passengers: nationalities.map((nationality, index) => ({
      firstName: `Traveller ${index + 1}`,
      nationality,
    })),
  });

const push = async (orgId: string) => {
  const response = await runCronJob(orgId, MTO_PUSH_JOB);

  expect(response.status).toBe(204);
};

const lastMonths = (mto: Awaited<ReturnType<typeof fakeMto>>) => mto.stats().at(-1)?.months ?? [];

const countriesOf = (mto: Awaited<ReturnType<typeof fakeMto>>, month: string) =>
  lastMonths(mto).find((counts) => counts.month === month)?.countries;

describe('MTO counts', () => {
  it('counts passengers of confirmed bookings by nationality in the month their departure starts', async () => {
    const { client, mto, departure } = await started();
    const confirmed = await book(client, departure.id, ['mn', 'MN', ' Germany ', '', 'Japan']);

    await client.bookings.confirm({ id: confirmed.id });
    await book(client, departure.id, ['CN', 'CN']);
    await client.mto.connect({ code: mto.code });

    const months = lastMonths(mto);

    expect(months).toHaveLength(13);
    expect(months.at(-1)?.month).toBe(thisMonth());
    expect(months.slice(0, -1).every(({ countries }) => countries.length === 0)).toBe(true);
    expect(countriesOf(mto, thisMonth())).toEqual([
      { code: '', name: 'Germany', count: 1 },
      { code: '', name: 'Japan', count: 1 },
      { code: '', name: 'Unknown', count: 1 },
      { code: 'MN', name: 'MN', count: 2 },
    ]);
  });

  it('sends on the schedule only when the counts changed, else asks MTO where it stands', async () => {
    const { orgId, client, mto, departure } = await started();
    const booking = await book(client, departure.id, ['KR']);

    await client.bookings.confirm({ id: booking.id });
    await client.mto.connect({ code: mto.code });
    await push(orgId);

    expect(mto.calls().slice(2)).toEqual(['GET /status']);

    await client.bookings.cancel({ id: booking.id, reason: 'Changed plans' });
    await push(orgId);

    expect(mto.calls().slice(3)).toEqual(['PUT /stats']);
    expect(countriesOf(mto, thisMonth())).toEqual([]);

    await client.mto.sync();

    expect(mto.stats()).toHaveLength(3);
  });

  it('keeps a refused push as the error, without failing the job, and recovers on the next run', async () => {
    const { orgId, client, mto } = await started();

    await client.mto.connect({ code: mto.code });
    mto.state.down = true;

    await expect(client.mto.sync()).resolves.toMatchObject({ lastError: 'Down for a moment' });
    expect(integrationOf(orgId, MTO_INTEGRATION)?.state).toBe('attention');

    await push(orgId);

    mto.state.down = false;
    await push(orgId);

    await expect(client.mto.get()).resolves.toMatchObject({ lastError: null });
    expect(integrationOf(orgId, MTO_INTEGRATION)?.state).toBe('connected');
  });

  it('does nothing for an organisation without a link', async () => {
    const orgId = newOrg();
    const response = await runCronJob(orgId, MTO_PUSH_JOB);

    expect(response.status).toBe(204);
    expect(integrationOf(orgId, MTO_INTEGRATION)).toBeUndefined();
  });
});
