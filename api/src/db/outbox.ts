import { sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import type { EventType } from '#/core.ts';
import type { Tx } from './client.ts';

// Core's functions for plugins on its database. They run in the plugin's own
// transaction, so an event or audit entry exists only if the change commits:
// core's event stream is TMS's transactional outbox.

export const CHANNEL_ACTOR = 'channel:';

const userOf = (actor: string | null | undefined) =>
  actor && !actor.startsWith(CHANNEL_ACTOR) ? actor : null;

export interface TmsEvent {
  orgId: string;
  type: EventType;
  /** The record it is about: `booking` and its id. */
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
  /** The booking customer: the event then shows on their timeline. */
  customerId?: string | null;
  summary?: string;
  actorUserId?: string | null;
  /** Retries with the same key publish once. */
  dedupeKey?: string;
}

export const publishEvent = async (tx: Tx, event: TmsEvent) => {
  await tx.execute(sql`
    select core_publish_event(
      p_org_id => ${event.orgId},
      p_source => ${PLUGIN},
      p_type => ${event.type},
      p_payload => ${JSON.stringify(event.payload)}::jsonb,
      p_subject_type => ${event.customerId ? 'customer' : null},
      p_subject_id => ${event.customerId ?? null},
      p_summary => ${event.summary ?? null},
      p_link => ${`/tms/${event.entityType}s/${event.entityId}`},
      p_dedupe_key => ${event.dedupeKey ?? null},
      p_actor_user_id => ${userOf(event.actorUserId)},
      p_entity_type => ${event.entityType},
      p_entity_id => ${event.entityId}
    )
  `);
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
      p_actor_user_id => ${userOf(entry.userId)},
      p_target_type => ${entry.targetType},
      p_target_id => ${entry.targetId},
      p_target_label => ${entry.targetLabel ?? null},
      p_changes => ${entry.changes ? JSON.stringify(entry.changes) : null}::jsonb
    )
  `);
};
