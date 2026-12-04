import { text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';

/** Where MTO holds the member's code (`docs/network.md` in the MTO plugin). */
export const MTO_STATUSES = ['issued', 'connected', 'disconnected'] as const;

/**
 * The organisation's link to MTO, the tourism association it is a member of: one row per
 * organisation. The connection code is sealed in core's vault; only its id is kept here.
 */
export const mtoLink = table(
  'mto_link',
  {
    ...base(),
    secretId: text().notNull(),
    /** The member company's name as MTO knows it. */
    memberName: text().notNull().default(''),
    status: text({ enum: MTO_STATUSES }).notNull().default('connected'),
    lastPushedAt: timestamp({ withTimezone: true }),
    /** The hash of the counts MTO last took; null until they are sent. */
    lastHash: text(),
    lastError: text(),
    connectedBy: text().notNull(),
  },
  (t) => [uniqueIndex('tms_mto_link_org_key').on(t.orgId)],
);
