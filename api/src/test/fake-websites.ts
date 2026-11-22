import { randomUUID } from 'node:crypto';
import type { Website } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { PLUGIN } from '#/config.ts';

interface Sites {
  byRecord: Map<string, Website>;
  down: boolean;
}

const orgs = new Map<string, Sites>();

const sitesOf = (orgId: string) => {
  let sites = orgs.get(orgId);

  if (!sites) {
    sites = { byRecord: new Map(), down: false };
    orgs.set(orgId, sites);
  }

  return sites;
};

const assertUp = (sites: Sites) => {
  if (sites.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};

/** Core's websites of this plugin, per organisation: `core.forOrg(orgId).websites`. */
export const websitesOf = (orgId: string) => {
  const sites = sitesOf(orgId);

  return {
    save: async (input: { recordId: string; name: string; origins: string[] }) => {
      assertUp(sites);

      const at = new Date().toISOString();
      const known = sites.byRecord.get(input.recordId);

      const website: Website = {
        id: known?.id ?? randomUUID(),
        plugin: PLUGIN,
        createdAt: known?.createdAt ?? at,
        updatedAt: at,
        ...input,
      };

      sites.byRecord.set(input.recordId, website);

      return website;
    },
  };
};

/** The website core keeps for the channel with this id. */
export const coreWebsite = (orgId: string, recordId: string) =>
  sitesOf(orgId).byRecord.get(recordId);

export const setWebsitesDown = (orgId: string, down: boolean) => {
  sitesOf(orgId).down = down;
};
