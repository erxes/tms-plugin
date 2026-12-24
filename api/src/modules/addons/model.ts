import { and, asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { addons, bookingAddons } from '#/db/schema/addons.ts';
import { bookings, SEAT_TAKING } from '#/db/schema/bookings.ts';
import type { CONTENT_LANGUAGES } from '#/db/schema/catalog.ts';
import { type PriceSnapshot } from '#/db/schema/price.ts';
import { totalsOf } from '../pricing/quote.ts';
import { conflict, found } from '../shared.ts';
import { NameTranslations, namedIn } from '../translations/names.ts';

const { orgId, ...columns } = getTableColumns(addons);
const { orgId: takenOrg, ...takenColumns } = getTableColumns(bookingAddons);

export const addonColumns = columns;

export const Addon = createSelectSchema(addons, { translations: NameTranslations }).omit({
  orgId: true,
});

export type AddonRow = z.infer<typeof Addon>;

/** An add-on a booking took, with the itinerary day its excursion runs on. */
export const TakenAddon = createSelectSchema(bookingAddons)
  .omit({ orgId: true })
  .extend({ dayNumber: z.int().nullable() });

export const loadAddon = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(addons).where(eq(addons.id, id)))[0], 'No such add-on');

/** The add-ons a booking took, in the order they were added. */
export const takenOf = (tx: Tx, bookingId: string) =>
  tx
    .select({ ...takenColumns, dayNumber: addons.dayNumber })
    .from(bookingAddons)
    .innerJoin(addons, eq(addons.id, bookingAddons.addonId))
    .where(eq(bookingAddons.bookingId, bookingId))
    .orderBy(asc(bookingAddons.createdAt), asc(bookingAddons.id));

interface Taken {
  addonId: string;
  name: string;
  unitPrice: number;
  quantity: number;
}

/** Price lines for taken add-ons: one per add-on and price, as it was sold. */
export const addonLines = (taken: Taken[]): PriceSnapshot['lines'] => {
  const lines = new Map<string, PriceSnapshot['lines'][number]>();

  for (const row of taken) {
    const key = `${row.addonId}:${row.unitPrice}`;
    const quantity = (lines.get(key)?.quantity ?? 0) + row.quantity;

    lines.set(key, {
      label: row.name,
      passengerType: '',
      quantity,
      unitPrice: row.unitPrice,
      amount: quantity * row.unitPrice,
      ruleId: '',
      addonId: row.addonId,
    });
  }

  return [...lines.values()];
};

/** The price with its add-on lines replaced by `extras`; discount and commission cover them as well. */
export const withAddons = (price: PriceSnapshot, extras: PriceSnapshot['lines']) =>
  totalsOf([...price.lines.filter((line) => !line.addonId), ...extras], price);

/** A booking's price with the add-on lines it holds now. */
export const repricedAddons = async (tx: Tx, bookingId: string, price: PriceSnapshot) =>
  withAddons(price, addonLines(await takenOf(tx, bookingId)));

/** Refuses an add-on a booking can't take: another tour's, off sale, for the wrong unit, or over its limit. */
export const checkTake = (
  addon: AddonRow,
  tourId: string,
  take: { forPassenger: boolean; quantity: number },
) => {
  const params = { name: addon.name };

  if (addon.tourId !== tourId) throw conflict('{{name}} is not an add-on of this tour', params);

  if (!addon.active) throw conflict('{{name}} is not on sale', params);

  if (addon.unit === 'per_passenger' && !take.forPassenger) {
    throw conflict('Choose the passenger who takes {{name}}', params);
  }

  if (addon.unit === 'per_booking' && take.forPassenger) {
    throw conflict('{{name}} is for the whole booking, not one passenger', params);
  }

  if (addon.maxQuantity !== null && take.quantity > addon.maxQuantity) {
    throw conflict('At most {{max}} of {{name}}', { ...params, max: addon.maxQuantity });
  }
};

type NewTaken = typeof bookingAddons.$inferInsert;

/** Saves taken add-ons; the same add-on twice for one passenger (or booking) is refused. */
export const saveTaken = async (tx: Tx, rows: NewTaken[]) => {
  if (!rows.length) return [];

  try {
    return await tx.insert(bookingAddons).values(rows).returning(takenColumns);
  } catch (error) {
    if (uniqueViolation(error) === 'tms_booking_addons_org_booking_addon_passenger_key') {
      throw conflict('The booking has that add-on already');
    }

    throw error;
  }
};

/** Per-passenger add-ons of a departure's travelling bookings, by passenger. */
export const addonsByPassenger = async (tx: Tx, departureId: string) => {
  const rows = await tx
    .select({
      passengerId: bookingAddons.passengerId,
      name: bookingAddons.name,
      quantity: bookingAddons.quantity,
      dayNumber: addons.dayNumber,
    })
    .from(bookingAddons)
    .innerJoin(bookings, eq(bookings.id, bookingAddons.bookingId))
    .innerJoin(addons, eq(addons.id, bookingAddons.addonId))
    .where(and(eq(bookings.departureId, departureId), inArray(bookings.status, [...SEAT_TAKING])))
    .orderBy(asc(addons.position), asc(bookingAddons.name));

  return Map.groupBy(
    rows.filter((row) => row.passengerId !== null),
    (row) => row.passengerId,
  );
};

/** What a traveller sees of an add-on on sale. */
export const PublicAddon = Addon.pick({
  id: true,
  name: true,
  description: true,
  unit: true,
  price: true,
  maxQuantity: true,
  dayNumber: true,
});

/** A tour's add-ons on sale, in their order, worded in `language`. */
export const onSaleAddons = async (
  tx: Tx,
  tourId: string,
  language: (typeof CONTENT_LANGUAGES)[number],
) => {
  const rows = await tx
    .select({
      id: addons.id,
      name: addons.name,
      description: addons.description,
      translations: addons.translations,
      unit: addons.unit,
      price: addons.price,
      maxQuantity: addons.maxQuantity,
      dayNumber: addons.dayNumber,
    })
    .from(addons)
    .where(and(eq(addons.tourId, tourId), eq(addons.active, true)))
    .orderBy(asc(addons.position), asc(addons.createdAt), asc(addons.id));

  return rows.map((row) => namedIn(row, language));
};
