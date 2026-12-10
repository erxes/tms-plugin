import { type AnyProcedure, call, isProcedure, resolveContractProcedures } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import type { ApiScope } from '#/db/schema/catalog.ts';
import type { Caller, Plan } from '#/public/caller.ts';
import { publicRouter } from '#/public/router.ts';
import { newOrg } from '#/test/helpers.ts';

const SCOPES: ApiScope[] = [
  'catalog:read',
  'bookings:read',
  'bookings:write',
  'bookings:confirm',
  'enquiries:write',
];

// Every website route, found by walking the router, so a new one is covered the day it lands.
const routes: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router: publicRouter, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) routes.push([path.join('.'), contract]);
});

const refused = async (procedure: AnyProcedure, scopes: ApiScope[], plan: Plan) => {
  const caller: Caller = {
    orgId: newOrg(),
    channelId: 'channel',
    portalId: 'portal',
    scopes,
    server: true,
  };

  // A signed-in traveller too, so `/me` routes run past their sign-in check.
  const customer = {
    orgId: caller.orgId,
    customerId: 'traveller',
    portalId: 'portal',
    agentId: null,
  };

  return call(procedure, {}, { context: { caller, plan, customer } }).then(
    () => false,
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === 'FORBIDDEN',
  );
};

const FULL: Plan = { tier: 'pro', access: 'full', saas: false, bundles: [] };

/** The scopes each route needs, and whether a read-only organisation is refused it. */
const EXPECTED: Record<string, { needs: ApiScope[]; changes: boolean }> = {
  'tours.list': { needs: ['catalog:read'], changes: false },
  'tours.get': { needs: ['catalog:read'], changes: false },
  'tours.facets': { needs: ['catalog:read'], changes: false },
  site: { needs: ['catalog:read'], changes: false },
  website: { needs: ['catalog:read'], changes: false },
  'departures.list': { needs: ['catalog:read'], changes: false },
  'departures.get': { needs: ['catalog:read'], changes: false },
  availability: { needs: ['catalog:read'], changes: false },
  'quotes.create': { needs: ['catalog:read'], changes: false },
  'enquiries.create': { needs: ['catalog:read', 'enquiries:write'], changes: true },
  'holds.create': { needs: ['bookings:write'], changes: true },
  'holds.get': { needs: ['bookings:read'], changes: false },
  'holds.release': { needs: ['bookings:write'], changes: true },
  'holds.confirm': { needs: ['bookings:write', 'bookings:confirm'], changes: true },
  'bookings.create': { needs: ['bookings:write'], changes: true },
  'bookings.itinerary': { needs: ['bookings:read'], changes: false },
  'bookings.get': { needs: ['bookings:read'], changes: false },
  'bookings.refreshPayments': { needs: ['bookings:read'], changes: false },
  'bookings.update': { needs: ['bookings:write'], changes: true },
  'bookings.confirm': { needs: ['bookings:confirm'], changes: true },
  'bookings.cancel': { needs: ['bookings:write'], changes: true },
  'bookings.find': { needs: ['bookings:read'], changes: false },
  'bookings.pay': { needs: ['bookings:write'], changes: true },
  // What paying offers: a read, so a read-only organisation may still list them.
  'payments.gateways': { needs: ['bookings:write'], changes: false },
  'payments.bankTransfer': { needs: ['bookings:write'], changes: false },
  // Paying by transfer cancels the booking's open online invoices.
  'bookings.bankTransfer': { needs: ['bookings:write'], changes: true },
  // The signed-in traveller's own: their token decides, not the channel's scopes.
  'me.me': { needs: [], changes: false },
  'me.bookings.list': { needs: [], changes: false },
  'me.bookings.get': { needs: [], changes: false },
  'me.bookings.pay': { needs: [], changes: false },
  'me.bookings.claim': { needs: [], changes: true },
  'me.bookings.bankTransfer': { needs: [], changes: false },
  'me.bookings.refreshPayments': { needs: [], changes: false },
  'me.bookings.paymentList': { needs: [], changes: false },
  'me.bookings.receipts': { needs: [], changes: false },
  'me.bookings.receipt': { needs: [], changes: false },
  'me.bookings.cancellation': { needs: [], changes: false },
  'me.bookings.requestCancellation': { needs: [], changes: false },
  'me.bookings.travellers': { needs: [], changes: false },
  'me.bookings.updateTraveller': { needs: [], changes: false },
  'me.waitlist.join': { needs: [], changes: true },
  'me.waitlist.list': { needs: [], changes: false },
  'me.waitlist.get': { needs: [], changes: false },
  'me.waitlist.leave': { needs: [], changes: true },
};

describe('every portal route', () => {
  it('is in the table', () => {
    expect(routes.map(([path]) => path).toSorted()).toEqual(Object.keys(EXPECTED).toSorted());
  });

  it.each(routes)('%s needs the scopes the table gives it', async (path, procedure) => {
    const needs: ApiScope[] = [];

    for (const scope of SCOPES) {
      if (
        await refused(
          procedure,
          SCOPES.filter((held) => held !== scope),
          FULL,
        )
      ) {
        needs.push(scope);
      }
    }

    const readOnly = await refused(procedure, SCOPES, { ...FULL, access: 'read_only' });

    expect({ path, needs, readOnly }).toEqual({
      path,
      needs: EXPECTED[path]?.needs,
      readOnly: EXPECTED[path]?.changes,
    });
  });
});
