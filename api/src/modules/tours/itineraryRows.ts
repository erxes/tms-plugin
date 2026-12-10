import { eq, getTableColumns } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { itineraries } from '#/db/schema/catalog.ts';
import { conflict, found } from '../shared.ts';

const { orgId: _orgId, ...columns } = getTableColumns(itineraries);

export { columns };

export const loadItinerary = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(itineraries).where(eq(itineraries.id, id)))[0],
    'No such itinerary',
  );

/** Writers serialize on the version row, including changes to its gallery. */
export const lockItinerary = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(itineraries).where(eq(itineraries.id, id)).for('update'))[0],
    'No such itinerary',
  );

export const loadDraft = async (tx: Tx, id: string) => {
  const itinerary = await lockItinerary(tx, id);

  if (itinerary.status !== 'draft') {
    throw conflict('A published itinerary never changes: start a new version');
  }

  return itinerary;
};
