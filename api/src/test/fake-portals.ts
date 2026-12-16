import { randomUUID } from 'node:crypto';
import type { Portal } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/**
 * A portal as `portals.service.ts` keeps it: one record per plugin, and a record is on one
 * portal. `detach` takes a record off and leaves the portal and its accounts.
 */
interface Entry {
  portal: Portal;
  plugins: Map<string, string>;
}

interface Portals {
  byId: Map<string, Entry>;
  down: boolean;
}

const orgs = new Map<string, Portals>();

const portalsIn = (orgId: string) => {
  let portals = orgs.get(orgId);

  if (!portals) {
    portals = { byId: new Map(), down: false };
    orgs.set(orgId, portals);
  }

  return portals;
};

const assertUp = (portals: Portals) => {
  if (portals.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};

const newPortal = (name: string, origins: string[]): Portal => {
  const at = new Date().toISOString();

  return {
    id: randomUUID(),
    name,
    senderName: null,
    origins,
    iosBundleIds: [],
    androidPackages: [],
    emailSignIn: true,
    phoneSignIn: true,
    passwordSignIn: false,
    phoneConnectionId: null,
    phoneTexts: true,
    smsConnectionId: null,
    mailConnectionId: null,
    fromEmail: null,
    replyTo: null,
    codeLanguage: 'en',
    codeEmailSubject: null,
    codeEmailBody: null,
    codeSmsText: null,
    googleConnectionId: null,
    appleConnectionId: null,
    facebookConnectionId: null,
    createdAt: at,
    updatedAt: at,
  };
};

const recordEntry = (portals: Portals, recordId: string) =>
  [...portals.byId.values()].find((entry) => [...entry.plugins.values()].includes(recordId));

const unlinkRecord = (portals: Portals, recordId: string) => {
  const entry = recordEntry(portals, recordId);

  if (!entry) return;

  for (const [plugin, record] of entry.plugins) {
    if (record === recordId) entry.plugins.delete(plugin);
  }
};

/** Core's portals this plugin's channels run, per organisation: `core.forOrg(orgId).portals`. */
export const portalsOf = (orgId: string) => {
  const portals = portalsIn(orgId);

  return {
    save: async (input: { recordId: string; name: string; origins: string[] }) => {
      assertUp(portals);

      const entry = recordEntry(portals, input.recordId);

      if (entry) {
        entry.portal.name = input.name;
        entry.portal.origins = input.origins;
        entry.portal.updatedAt = new Date().toISOString();

        return entry.portal;
      }

      const portal = newPortal(input.name, input.origins);

      portals.byId.set(portal.id, { portal, plugins: new Map([['tms', input.recordId]]) });

      return portal;
    },
    list: async () => {
      assertUp(portals);

      return {
        data: [...portals.byId.values()].map((entry) => ({
          id: entry.portal.id,
          name: entry.portal.name,
          origins: entry.portal.origins,
          plugins: [...entry.plugins.keys()],
        })),
      };
    },
    get: async ({ id }: { id: string }) => {
      assertUp(portals);

      const entry = portals.byId.get(id);

      if (!entry) throw new ORPCError('NOT_FOUND', { status: 404 });

      // As core answers it: the whole portal, its plugins and how many accounts it has.
      return { ...entry.portal, plugins: [...entry.plugins.keys()], accounts: 0 };
    },
    attach: async ({ id, recordId }: { id: string; recordId: string }) => {
      assertUp(portals);

      const entry = portals.byId.get(id);

      if (!entry) throw new ORPCError('NOT_FOUND', { status: 404 });

      unlinkRecord(portals, recordId);
      entry.plugins.set('tms', recordId);

      return { portalId: id, plugin: 'tms', recordId };
    },
    detach: async ({ recordId }: { recordId: string }) => {
      assertUp(portals);

      if (!recordEntry(portals, recordId)) {
        throw new ORPCError('UNKNOWN_PORTAL', { status: 400 });
      }

      unlinkRecord(portals, recordId);

      return { ok: true };
    },
  };
};

/** A portal a member made in Settings › Portals, with no plugin records on it yet. */
export const addPortal = (orgId: string, name: string, origins: string[] = []) => {
  const portals = portalsIn(orgId);
  const portal = newPortal(name, origins);

  portals.byId.set(portal.id, { portal, plugins: new Map() });

  return portal;
};

/** A member changes the portal's web addresses in Settings › Portals. */
export const setPortalOrigins = (orgId: string, portalId: string, origins: string[]) => {
  const entry = portalsIn(orgId).byId.get(portalId);

  if (!entry) throw new Error(`no portal ${portalId}`);

  entry.portal.origins = origins;
};

/** The portal core keeps for the channel with this id. */
export const corePortal = (orgId: string, recordId: string) =>
  recordEntry(portalsIn(orgId), recordId)?.portal;

export const setPortalsDown = (orgId: string, down: boolean) => {
  portalsIn(orgId).down = down;
};
