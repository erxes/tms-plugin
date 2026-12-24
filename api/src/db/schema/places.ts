import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  integer,
  jsonb,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { channels, type NameTranslations } from './catalog.ts';
import { base, table } from '../table.ts';

/**
 * A name tours use, kept as the organisation's own record with a picture and a few words for its
 * website. Tours, their published revisions and enquiries store the name itself; the list adds
 * what the name lacks. Names are unique per organisation, ignoring case.
 */
const placeTable = <N extends string>(name: N) =>
  table(
    name,
    {
      ...base(),
      /** Null makes this record available to every sales channel. */
      channelId: text(),
      name: text().notNull(),
      description: text().notNull().default(''),
      translations: jsonb().$type<NameTranslations>().notNull().default({}),
      /** A file in core's storage; null: none, and the website shows a tour's cover instead. */
      imageId: text(),
      active: boolean().notNull().default(true),
      position: integer().notNull().default(0),
      createdBy: text().notNull(),
    },
    (t) => [
      foreignKey({
        name: `tms_${name}_channel_fk`,
        columns: [t.orgId, t.channelId],
        foreignColumns: [channels.orgId, channels.id],
      }),
      uniqueIndex(`tms_${name}_org_name_key`).on(t.orgId, sql`lower(${t.name})`),
      unique(`tms_${name}_org_id_key`).on(t.orgId, t.id),
    ],
  );

/** Where tours go: each name `tms_tours.destinations` holds. */
export const destinations = placeTable('destinations');

/** How tours are classed: each name `tms_tours.category` holds. */
export const tourCategories = placeTable('tour_categories');

export type PlaceTable = typeof destinations | typeof tourCategories;
