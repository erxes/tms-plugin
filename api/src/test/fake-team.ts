import type { CustomerNotificationInput, NotificationInput } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

interface Member {
  id: string;
  role: string;
  isActive: boolean;
}

interface Team {
  members: Member[];
  sent: NotificationInput[];
  told: CustomerNotificationInput[];
  seen: Set<string>;
  down: boolean;
}

const teams = new Map<string, Team>();

const teamOf = (orgId: string) => {
  let team = teams.get(orgId);

  if (!team) {
    team = { members: [], sent: [], told: [], seen: new Set(), down: false };
    teams.set(orgId, team);
  }

  return team;
};

export const sentToCustomers = (orgId: string) => teamOf(orgId).told;

export const addMember = (orgId: string, id: string, role = 'member', isActive = true) => {
  teamOf(orgId).members.push({ id, role, isActive });
};

export const sentNotifications = (orgId: string) => teamOf(orgId).sent;

export const setNotificationsDown = (orgId: string, down: boolean) => {
  teamOf(orgId).down = down;
};

const page = <T>(data: T[]) => ({
  data,
  pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
  totalCount: data.length,
});

export const teamFor = (orgId: string, knows: (customerId: string) => boolean) => {
  const team = teamOf(orgId);

  return {
    users: {
      list: async (query: { ids?: string; role?: string; isActive?: boolean }) => {
        const ids = query.ids?.split(',');

        return page(
          team.members
            .filter(
              (member) =>
                (!ids || ids.includes(member.id)) &&
                (!query.role || member.role === query.role) &&
                (query.isActive === undefined || member.isActive === query.isActive),
            )
            .map(({ id }) => ({ id })),
        );
      },
    },
    notifications: {
      create: async (input: NotificationInput) => {
        if (team.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

        const fresh = input.userIds.filter(
          (id) => id !== input.actorUserId && !team.seen.has(`${id}:${input.dedupeKey}`),
        );

        for (const id of fresh) team.seen.add(`${id}:${input.dedupeKey}`);

        if (fresh.length) team.sent.push({ ...input, userIds: fresh });

        return { created: fresh.length, skipped: input.userIds.length - fresh.length };
      },
    },
    customerNotifications: {
      create: async (input: CustomerNotificationInput) => {
        if (team.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

        // As core: a link opens on one portal, so it comes with that portal.
        if (input.link && !input.portalId) throw new ORPCError('INVALID_INPUT', { status: 400 });

        const ids = input.customerIds ?? [];

        if (!ids.every(knows)) throw new ORPCError('INVALID_RECIPIENT', { status: 400 });

        const fresh = ids.filter((id) => !team.seen.has(`customer:${id}:${input.dedupeKey}`));

        for (const id of fresh) team.seen.add(`customer:${id}:${input.dedupeKey}`);

        if (fresh.length) team.told.push({ ...input, customerIds: fresh });

        return { created: fresh.length, skipped: ids.length - fresh.length };
      },
    },
  };
};
