import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { base, table } from '../table.ts';
import { passengers, ROOM_TYPES } from './bookings.ts';
import { departures } from './catalog.ts';

/**
 * A room on a departure's rooming list, the same room every night of the tour. `unplannedSingle`:
 * a solo traveller who asked to share was left alone, so staff charge or waive the supplement.
 */
export const rooms = table(
  'rooms',
  {
    ...base(),
    departureId: text().notNull(),
    roomType: text({ enum: ROOM_TYPES }).notNull(),
    /** The hotel's room number or a name, once known. */
    label: text().notNull().default(''),
    unplannedSingle: boolean().notNull().default(false),
    position: integer().notNull().default(0),
  },
  (t) => [
    index('tms_rooms_org_departure_idx').on(t.orgId, t.departureId, t.position),
    unique('tms_rooms_org_id_key').on(t.orgId, t.id),
    check('tms_rooms_position_check', sql`${t.position} >= 0`),
    foreignKey({
      name: 'tms_rooms_departure_fk',
      columns: [t.orgId, t.departureId],
      foreignColumns: [departures.orgId, departures.id],
    }).onDelete('cascade'),
  ],
);

/** Who sleeps in a room: a passenger is in one room at most. */
export const roomOccupants = table(
  'room_occupants',
  {
    ...base(),
    roomId: text().notNull(),
    passengerId: text().notNull(),
  },
  (t) => [
    uniqueIndex('tms_room_occupants_org_passenger_key').on(t.orgId, t.passengerId),
    index('tms_room_occupants_org_room_idx').on(t.orgId, t.roomId),
    foreignKey({
      name: 'tms_room_occupants_room_fk',
      columns: [t.orgId, t.roomId],
      foreignColumns: [rooms.orgId, rooms.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tms_room_occupants_passenger_fk',
      columns: [t.orgId, t.passengerId],
      foreignColumns: [passengers.orgId, passengers.id],
    }).onDelete('cascade'),
  ],
);
