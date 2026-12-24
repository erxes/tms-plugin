import type { FilterFields } from '@erxes/plugin-sdk/filter';
import { type AnyColumn, eq, getTableColumns, type SQL } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { destinations } from '#/db/schema/places.ts';
import { found, Id, Name, Text } from '../shared.ts';
import { NameTranslations } from '../translations/names.ts';
import { type PlaceUse, toursUsing } from './uses.ts';

/** A destination or tour category, with how many tours use its name. */
export const Place = createSelectSchema(destinations, { translations: NameTranslations })
  .omit({ orgId: true })
  .extend({ tours: z.int() });

export type PlaceRow = z.infer<typeof Place>;

export const PlaceFields = z.object({
  channelId: Id.nullable(),
  name: Name,
  description: Text,
  translations: NameTranslations,
  /** A picture in core's file storage; null takes it away. */
  imageId: Id.nullable(),
  active: z.boolean(),
  position: z.int().min(0).max(100_000),
});

export const PLACE_SORTABLE = ['name', 'tours', 'createdAt'] as const;

/** What a destination or category list's filter bar offers. */
export const placeFilter = (use: PlaceUse) =>
  ({
    'subject.name': { type: 'text', expr: use.table.name },
    'subject.tours': { type: 'number', expr: toursUsing(use) },
    'subject.active': { type: 'boolean', expr: use.table.active },
    'subject.createdAt': { type: 'date', expr: use.table.createdAt },
    'subject.createdBy': { type: 'member', expr: use.table.createdBy },
  }) satisfies FilterFields;

export const placeSorts = (use: PlaceUse) =>
  ({
    name: use.table.name,
    tours: toursUsing(use),
    createdAt: use.table.createdAt,
  }) satisfies Record<(typeof PLACE_SORTABLE)[number], AnyColumn | SQL>;

/** A row's columns, its tour count included. */
export const placeColumns = (use: PlaceUse) => {
  const { orgId: _orgId, ...columns } = getTableColumns(use.table);

  return { ...columns, tours: toursUsing(use) };
};

export const loadPlace = async (tx: Tx, use: PlaceUse, id: string, missing: string) =>
  found(
    (await tx.select(placeColumns(use)).from(use.table).where(eq(use.table.id, id)))[0],
    missing,
  );

/** What a member sets, as the audit records it. */
export const termsOf = ({
  channelId,
  name,
  description,
  translations,
  imageId,
  active,
  position,
}: PlaceRow) => ({
  channelId,
  name,
  description,
  translations,
  imageId,
  active,
  position,
});
