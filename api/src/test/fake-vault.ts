import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';

/**
 * Core's secret vault and its integration tiles, per organisation, in memory for fake-core.ts.
 * Tests read the saved values with `secretsOf` and a tile with `integrationOf`.
 */
type Tile = {
  state: 'attention' | 'connected' | 'not-set-up' | 'off' | 'ready';
  count: number | null;
};

const vaults = new Map<string, Map<string, string>>();

const tiles = new Map<string, Tile>();

const ungranted = new Set<string>();

const vaultOf = (org: string) => {
  const found = vaults.get(org) ?? new Map<string, string>();

  vaults.set(org, found);

  return found;
};

const missing = () => new ORPCError('NOT_FOUND', { status: 404, message: 'Secret not found' });

const held = (org: string, id: string) => {
  const value = vaultOf(org).get(id);

  if (value === undefined) {
    throw missing();
  }

  return value;
};

export const fakeVault = (org: string) => ({
  save: async ({ value }: { value: string }) => {
    if (ungranted.has(org)) throw new ORPCError('SCOPE_REQUIRED', { status: 403 });

    const id = randomUUID();

    vaultOf(org).set(id, value);

    return { id };
  },
  replace: async ({ id, value }: { id: string; value: string }) => {
    held(org, id);
    vaultOf(org).set(id, value);

    return { id };
  },
  read: async ({ id }: { id: string }) => ({ value: held(org, id) }),
  remove: async ({ id }: { id: string }) => {
    held(org, id);
    vaultOf(org).delete(id);

    return { ok: true as const };
  },
});

export const reportIntegration = async (
  orgId: string,
  key: string,
  state: Tile['state'],
  count: number | null = null,
) => {
  const tile = { state, count };

  tiles.set(`${orgId}:${key}`, tile);

  return tile;
};

/** Core refuses the vault, as before the owner grants `secrets:write`. */
export const setVaultGranted = (org: string, granted: boolean) => {
  if (granted) ungranted.delete(org);
  else ungranted.add(org);
};

/** The values the organisation's vault holds. */
export const secretsOf = (org: string) => [...vaultOf(org).values()];

export const integrationOf = (org: string, key: string) => tiles.get(`${org}:${key}`);
