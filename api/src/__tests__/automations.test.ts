import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { RecordType } from '#/automations.ts';
import { manifest, PERMISSIONS } from '#/core.ts';
import { createApp } from '#/server.ts';
import { ALL, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';
import { fakeCoreTokens } from '#/test/session.ts';

// Core warns when an event's id field names no record type, or an event no record
// (apps/api/src/modules/plugins/manifestWarnings.ts): these keys are its rule.
const ID_KEY = /[a-z]Ids?$/;
const CORE_ID_KEY = /^(customer|company|subject)Ids?$/;

/** A channel's own product id for the tour: not a TMS record, so no picker lists it. */
const NOT_A_RECORD = ['externalProductId'];

const Choices = z.array(z.object({ value: z.string(), label: z.string() }));

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;
let session: Awaited<ReturnType<typeof fakeCoreTokens>>['session'];

beforeAll(async () => {
  ({ session } = await fakeCoreTokens());

  await new Promise<void>((resolve) => {
    server = createApp().listen(0, () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
});

const records = async (type: string, token?: string) => {
  const response = await fetch(`${base}/api/automations/records/${type}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

  return { status: response.status, body: await response.json() };
};

describe('automations', () => {
  it('names every event’s record, and the record type of every TMS id it carries', () => {
    const events = manifest.events ?? [];

    expect(events.length).toBeGreaterThan(40);
    expect(events.filter((event) => !event.record).map((event) => event.type)).toEqual([]);

    const fields = events.flatMap((event) => event.fields ?? []);

    const untyped = fields.filter(
      (field) =>
        field.type === 'text' &&
        ID_KEY.test(field.key) &&
        !CORE_ID_KEY.test(field.key) &&
        !field.recordType,
    );

    expect([...new Set(untyped.map((field) => field.key))]).toEqual(NOT_A_RECORD);
    expect(
      fields.filter((field) => field.recordType && !RecordType.safeParse(field.recordType).success),
    ).toEqual([]);
  });

  it('lists an organisation’s own records for a picker, and only with the permission', async () => {
    const org = newOrg();
    const { tour, departure } = await openDeparture(clientAs(org));
    const other = await openDeparture(clientAs(newOrg()));

    const tours = await records('tour', await session(org, 'user-1', [PERMISSIONS.view]));

    expect(tours.status).toBe(200);
    expect(Choices.parse(tours.body)).toEqual([
      { value: tour.id, label: `${tour.code} · ${tour.name}` },
    ]);
    expect(JSON.stringify(tours.body)).not.toContain(other.tour.id);

    const departures = Choices.parse(
      (await records('departure', await session(org, 'user-1', ALL))).body,
    );

    expect(departures).toEqual([{ value: departure.id, label: departure.code }]);

    // Costs need the cost permission; an unknown type and no token are refused.
    expect((await records('cost', await session(org, 'user-1', [PERMISSIONS.view]))).status).toBe(
      403,
    );
    expect((await records('invoice', await session(org, 'user-1', ALL))).status).toBe(404);
    expect((await records('tour')).status).toBe(401);
  });

  it('answers every record type the events name', async () => {
    const org = newOrg();

    await openDeparture(clientAs(org));

    const token = await session(org, 'user-1', ALL);

    for (const type of RecordType.options) {
      const answer = await records(type, token);

      expect({ type, status: answer.status }).toEqual({ type, status: 200 });
      expect(Choices.safeParse(answer.body).success).toBe(true);
    }
  });
});
