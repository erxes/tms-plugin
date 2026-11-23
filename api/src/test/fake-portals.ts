import { randomUUID } from 'node:crypto';
import type { Portal } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

interface Portals {
  byRecord: Map<string, Portal>;
  down: boolean;
}

const orgs = new Map<string, Portals>();

const portalsIn = (orgId: string) => {
  let portals = orgs.get(orgId);

  if (!portals) {
    portals = { byRecord: new Map(), down: false };
    orgs.set(orgId, portals);
  }

  return portals;
};

const assertUp = (portals: Portals) => {
  if (portals.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });
};

/** Core's portals this plugin's channels run, per organisation: `core.forOrg(orgId).portals`. */
export const portalsOf = (orgId: string) => {
  const portals = portalsIn(orgId);

  return {
    save: async (input: { recordId: string; name: string; origins: string[] }) => {
      assertUp(portals);

      const at = new Date().toISOString();
      const known = portals.byRecord.get(input.recordId);

      const portal: Portal = {
        id: known?.id ?? randomUUID(),
        name: input.name,
        senderName: null,
        origins: input.origins,
        iosBundleIds: [],
        androidPackages: [],
        emailSignIn: true,
        phoneSignIn: true,
        phoneConnectionId: null,
        phoneTexts: true,
        smsConnectionId: null,
        fromEmail: null,
        replyTo: null,
        codeLanguage: 'en',
        codeEmailSubject: null,
        codeEmailBody: null,
        codeSmsText: null,
        googleConnectionId: null,
        appleConnectionId: null,
        facebookConnectionId: null,
        createdAt: known?.createdAt ?? at,
        updatedAt: at,
      };

      portals.byRecord.set(input.recordId, portal);

      return portal;
    },
  };
};

/** The portal core keeps for the channel with this id. */
export const corePortal = (orgId: string, recordId: string) =>
  portalsIn(orgId).byRecord.get(recordId);

export const setPortalsDown = (orgId: string, down: boolean) => {
  portalsIn(orgId).down = down;
};
