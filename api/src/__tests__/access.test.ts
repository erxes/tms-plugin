import type { PluginMember } from '@erxes/plugin-sdk';
import { type AnyProcedure, call, isProcedure, resolveContractProcedures } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { manifest, PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';
import { newOrg } from '#/test/helpers.ts';
import { EXPECTED } from './access-expectations.ts';

const ALL = Object.values(PERMISSIONS);

const memberWith = (permissions: string[], canChange = true): PluginMember => ({
  userId: 'walker',
  orgId: newOrg(),
  role: 'member',
  permissions,
  can: (action) => permissions.includes(action),
  tier: 'pro',
  access: canChange ? 'full' : 'read_only',
  canChange: () => canChange,
  saas: false,
  bundles: [],
});

// Every procedure, found by walking the router, so a new one is covered the day it lands.
const procedures: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) procedures.push([path.join('.'), contract]);
});

// Properties pick their permission from the record type, so they need a valid input to reach it.
const INPUTS: Record<string, unknown> = {
  'properties.get': { type: 'booking', id: 'b1' },
  'properties.save': { type: 'booking', id: 'b1', patch: {} },
};

const refused = async (path: string, procedure: AnyProcedure, member: PluginMember) =>
  call(procedure, INPUTS[path] ?? {}, { context: { member } }).then(
    () => false,
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === 'FORBIDDEN',
  );

/** The permissions a procedure needs: each one whose loss alone gets the member refused. */
const gatesOf = async (path: string, procedure: AnyProcedure) => {
  const gates: string[] = [];

  for (const permission of ALL) {
    if (await refused(path, procedure, memberWith(ALL.filter((held) => held !== permission)))) {
      gates.push(permission);
    }
  }

  return gates.toSorted();
};

// Any member may ask, so the UI can hide or lock the rest: who is signed in and what they hold,
// and the MTO membership Tours locks on.
const OPEN = new Set(['settings.me', 'mto.membership']);

describe('every procedure', () => {
  it('is found in the router', () => {
    expect(procedures.length).toBeGreaterThan(90);
  });

  it.each(procedures.filter(([path]) => !OPEN.has(path)))(
    '%s refuses a member with no permissions',
    async (path, procedure) => {
      expect(await refused(path, procedure, memberWith([]))).toBe(true);
    },
  );

  it.each(procedures)(
    '%s needs the permission and change right the table gives it',
    async (path, procedure) => {
      const gates = await gatesOf(path, procedure);
      const readOnly = await refused(path, procedure, memberWith(ALL, false));
      const expected = EXPECTED[path];

      expect({ path, gates, readOnly }).toEqual({
        path,
        gates: expected?.needs.toSorted() ?? [],
        readOnly: expected?.changes ?? false,
      });
    },
  );
});

// Core refuses the whole manifest when a set names a permission it doesn't declare.
describe('every permission set', () => {
  const declared = manifest.permissions.map(({ action }) => action);

  it.each(manifest.permissionSets)('$key names only declared permissions', (set) => {
    expect(declared).toEqual(expect.arrayContaining(set.permissions));
  });
});
