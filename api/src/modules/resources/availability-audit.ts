import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { publishEvent, recordAudit } from '#/db/outbox.ts';
import type { resourceUnavailability } from '#/db/schema/availability.ts';
import { say } from '#/sentences.ts';

type Terms = Pick<
  typeof resourceUnavailability.$inferSelect,
  'startsAt' | 'endsAt' | 'kind' | 'status' | 'description'
>;

const termsOf = ({ startsAt, endsAt, kind, status, description }: Terms) => ({
  startsAt,
  endsAt,
  kind,
  status,
  description,
});

export const auditAvailability = async (
  tx: Tx,
  member: PluginMember,
  name: string,
  record: Terms & { id: string; resourceId: string },
  before?: Terms,
) => {
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: before ? 'tms.resource.unavailability_updated' : 'tms.resource.unavailability_created',
    targetType: 'resource',
    targetId: record.resourceId,
    targetLabel: name,
    changes: {
      unavailabilityId: record.id,
      before: before ? termsOf(before) : null,
      after: termsOf(record),
    },
  });
  await publishEvent(tx, {
    orgId: member.orgId,
    type: 'tms.resource.unavailability_changed',
    entityType: 'resource',
    entityId: record.resourceId,
    payload: {
      resourceId: record.resourceId,
      kind: record.kind,
      status: record.status,
      startsAt: record.startsAt.toISOString(),
      endsAt: record.endsAt.toISOString(),
    },
    summary: say(before ? 'resourceUnavailabilityChanged' : 'resourceUnavailabilityAdded', {
      resource: name,
    }),
    actorUserId: member.userId,
  });
};
