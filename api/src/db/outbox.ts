import { isDeepStrictEqual } from 'node:util';
import { sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import { type EventType, type PayloadOf, type Timeline, TIMELINES } from '#/timelines.ts';
import { queueNotices } from '#/modules/notifications/queue.ts';
import { queueWaitlist } from '#/modules/waitlist/queue.ts';
import type { Tx } from './client.ts';

// Core's functions for plugins on its database. They run in the plugin's own
// transaction, so an event or audit entry exists only if the change commits:
// core's event stream is TMS's transactional outbox.

export const CHANNEL_ACTOR = 'channel:';

export const CUSTOMER_ACTOR = 'customer:';

export const staffUserOf = (actor: string | null | undefined) =>
  actor && !actor.startsWith(CHANNEL_ACTOR) && !actor.startsWith(CUSTOMER_ACTOR) ? actor : null;

interface EventBase {
  orgId: string;
  entityType: Timeline;
  entityId: string;
  /** The booking customer: the event then shows on their timeline. */
  customerId?: string | null;
  companyId?: string | null;
  summary: string;
  actorUserId?: string | null;
  /** Retries with the same key publish once. */
  dedupeKey?: string;
}

export type TmsEvent<Type extends EventType> = EventBase & { type: Type; payload: PayloadOf<Type> };

export const changedFields = (before: Record<string, unknown>, fields: Record<string, unknown>) =>
  Object.keys(fields).filter(
    (key) => fields[key] !== undefined && !isDeepStrictEqual(fields[key], before[key]),
  );

export const changedSummary = (changed: string[], what: string) => {
  const words = changed.map((key) => key.replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase());

  const last = words.pop();

  if (!last) return `Changed ${what}`;

  return `Changed ${words.length ? `${words.join(', ')} and ${last}` : last} of ${what}`;
};

const subjectOf = (event: EventBase) => {
  if (event.customerId) return { type: 'customer', id: event.customerId };

  if (event.companyId) return { type: 'company', id: event.companyId };

  return { type: null, id: null };
};

export const publishEvent = async <Type extends EventType>(tx: Tx, event: TmsEvent<Type>) => {
  const subject = subjectOf(event);

  await tx.execute(sql`
    select core_publish_event(
      p_org_id => ${event.orgId},
      p_source => ${PLUGIN},
      p_type => ${event.type},
      p_payload => ${JSON.stringify(event.payload)}::jsonb,
      p_subject_type => ${subject.type},
      p_subject_id => ${subject.id},
      p_summary => ${event.summary},
      p_link => ${`/${PLUGIN}/${TIMELINES[event.entityType].path}/${event.entityId}`},
      p_dedupe_key => ${event.dedupeKey ?? null},
      p_actor_user_id => ${staffUserOf(event.actorUserId)},
      p_entity_type => ${`${PLUGIN}.${event.entityType}`},
      p_entity_id => ${event.entityId}
    )
  `);
  await queueNotices(tx, event);
  await queueWaitlist(tx, event);
};

export interface AuditEntry {
  orgId: string;
  userId: string | null;
  /** `tms.booking.cancelled` */
  action: `tms.${string}`;
  targetType: string;
  targetId: string;
  targetLabel?: string;
  changes?: Record<string, unknown>;
}

/** Core's audit log (hash-chained), for changes people must be able to account for. */
export const recordAudit = async (tx: Tx, entry: AuditEntry) => {
  await tx.execute(sql`
    select core_record_audit(
      p_org_id => ${entry.orgId},
      p_source => ${PLUGIN},
      p_action => ${entry.action},
      p_actor_user_id => ${staffUserOf(entry.userId)},
      p_target_type => ${entry.targetType},
      p_target_id => ${entry.targetId},
      p_target_label => ${entry.targetLabel ?? null},
      p_changes => ${entry.changes ? JSON.stringify(entry.changes) : null}::jsonb
    )
  `);
};
