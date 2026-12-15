import { getTableName } from 'drizzle-orm';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { conflict } from '../shared.ts';
import { loadPlace, type PlaceRow } from './model.ts';
import { CATEGORY_USE, DESTINATION_USE, type PlaceUse } from './uses.ts';

/** What tells destinations and tour categories apart. */
export interface Kind {
  use: PlaceUse;
  /** The audit's target type; its actions are `tms.<record>.created` and so on. */
  record: 'destination' | 'tour_category';
  /** As a sentence names one: "destination", "tour category". */
  noun: string;
  missing: string;
  taken: string;
}

export const DESTINATION: Kind = {
  use: DESTINATION_USE,
  record: 'destination',
  noun: 'destination',
  missing: 'No such destination',
  taken: 'Another destination has this name',
};

export const TOUR_CATEGORY: Kind = {
  use: CATEGORY_USE,
  record: 'tour_category',
  noun: 'tour category',
  missing: 'No such tour category',
  taken: 'Another tour category has this name',
};

export const loadOf = (kind: Kind) => (tx: Tx, id: string) =>
  loadPlace(tx, kind.use, id, kind.missing);

/** For a save's `.catch()`: another record with the name, ignoring case, is a conflict. */
export const takenOf =
  (kind: Kind) =>
  (error: unknown): never => {
    if (uniqueViolation(error) === `${getTableName(kind.use.table)}_org_name_key`) {
      throw conflict(kind.taken);
    }

    throw error;
  };

export const auditOf =
  (kind: Kind) =>
  (
    tx: Tx,
    member: { orgId: string; userId: string },
    verb: 'created' | 'updated' | 'deleted',
    row: PlaceRow,
    changes: Record<string, unknown>,
  ) =>
    recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: `tms.${kind.record}.${verb}`,
      targetType: kind.record,
      targetId: row.id,
      targetLabel: row.name,
      changes,
    });
