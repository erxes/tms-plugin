import { and, asc, count, countDistinct, eq, inArray, max, sum } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { ADDON_UNITS, addons, bookingAddons } from '#/db/schema/addons.ts';
import { bookings, SEAT_TAKING } from '#/db/schema/bookings.ts';
import { reads, writes } from '#/orpc.ts';
import { conflict, found, Id, Money, Name, Text } from '../shared.ts';
import { loadTour } from '../tours/tours.ts';
import { libraryAddonsOf } from './library.ts';
import { NameTranslations } from '../translations/names.ts';
import { Addon, addonColumns, loadAddon } from './model.ts';

const Fields = z.object({
  name: Name,
  description: Text.optional(),
  translations: NameTranslations.optional(),
  unit: z.enum(ADDON_UNITS).optional(),
  price: Money,
  /** Most a booking, or a passenger when priced per passenger, can take; null is no limit. */
  maxQuantity: z.int().min(1).max(10_000).nullable().optional(),
  /** The itinerary day an optional excursion runs on. */
  dayNumber: z.int().min(1).max(365).nullable().optional(),
  active: z.boolean().optional(),
  position: z.int().min(0).max(10_000).optional(),
});

/** An excursion's day must be one of the tour's days. */
const checkDay = async (tx: Tx, tourId: string, dayNumber: number | null | undefined) => {
  if (!dayNumber) return;

  const tour = await loadTour(tx, tourId);

  if (dayNumber > tour.durationDays) {
    throw conflict('The tour has {{days}} days', { days: tour.durationDays });
  }
};

const list = reads(PERMISSIONS.view)
  .route({ summary: "List a tour's add-ons in their order; `active` keeps only those on sale" })
  .input(z.object({ tourId: Id, active: z.boolean().optional() }))
  .output(z.array(Addon))
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select(addonColumns)
      .from(addons)
      .where(
        and(
          eq(addons.tourId, input.tourId),
          input.active === undefined ? undefined : eq(addons.active, input.active),
        ),
      )
      .orderBy(asc(addons.position), asc(addons.createdAt), asc(addons.id)),
  );

const get = reads(PERMISSIONS.view)
  .route({ summary: 'One add-on of a tour' })
  .input(z.object({ id: Id }))
  .output(Addon)
  .handler(async ({ input, context: { tx } }) => loadAddon(tx, input.id));

const create = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      "Add an add-on to a tour: price in minor units of the tour's currency, per passenger or per booking, optionally on one itinerary day",
  })
  .input(Fields.extend({ tourId: Id }))
  .output(Addon)
  .handler(async ({ input, context: { tx, member } }) => {
    await loadTour(tx, input.tourId);
    await checkDay(tx, input.tourId, input.dayNumber);

    const [addon] = await tx
      .insert(addons)
      .values({ ...input, orgId: member.orgId })
      .returning(addonColumns);

    return found(addon, 'The add-on was not saved');
  });

const addFromLibrary = writes(PERMISSIONS.tourManage)
  .route({
    summary:
      "Copy library add-ons into a tour, after its own, on sale; each must be in the tour's currency",
  })
  .input(
    z.object({
      tourId: Id,
      /** In the order the tour lists them; an item named twice is copied once. */
      ids: z
        .array(Id)
        .min(1)
        .max(100)
        .transform((ids) => [...new Set(ids)]),
    }),
  )
  .output(z.array(Addon))
  .handler(async ({ input, context: { tx, member } }) => {
    const tour = await loadTour(tx, input.tourId);
    const picked = await libraryAddonsOf(tx, input.ids);
    const other = picked.find((item) => item.currency !== tour.currency);

    if (other) {
      throw conflict('{{name}} is priced in {{currency}}, the tour in {{tourCurrency}}', {
        name: other.name,
        currency: other.currency,
        tourCurrency: tour.currency,
      });
    }

    const [last] = await tx
      .select({ position: max(addons.position) })
      .from(addons)
      .where(eq(addons.tourId, tour.id));

    const next = (last?.position ?? -1) + 1;

    return tx
      .insert(addons)
      .values(
        picked.map((item, index) => ({
          orgId: member.orgId,
          tourId: tour.id,
          name: item.name,
          description: item.description,
          translations: item.translations,
          unit: item.unit,
          price: item.price,
          active: true,
          position: next + index,
        })),
      )
      .returning(addonColumns);
  });

const update = writes(PERMISSIONS.tourManage)
  .route({
    summary: 'Change an add-on; bookings that took it keep the name and price they were sold at',
  })
  .input(Fields.partial().extend({ id: Id }))
  .output(Addon)
  .handler(async ({ input: { id, ...fields }, context: { tx } }) => {
    const current = await loadAddon(tx, id);

    await checkDay(tx, current.tourId, fields.dayNumber);

    const [addon] = await tx
      .update(addons)
      .set(fields)
      .where(eq(addons.id, id))
      .returning(addonColumns);

    return found(addon, 'No such add-on');
  });

const remove = writes(PERMISSIONS.tourManage)
  .route({ summary: 'Delete an add-on no booking took; switch one that was sold off instead' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const addon = await loadAddon(tx, input.id);

    const [taken] = await tx
      .select({ n: count() })
      .from(bookingAddons)
      .where(eq(bookingAddons.addonId, addon.id));

    if (taken?.n)
      throw conflict('Bookings took {{name}}: switch it off instead', { name: addon.name });

    await tx.delete(addons).where(eq(addons.id, addon.id));

    return { id: addon.id };
  });

/** How many of a departure's travelling bookings and passengers take each add-on. */
const summary = reads(PERMISSIONS.bookingView)
  .route({
    summary:
      "Count each add-on taken on a departure's seat-taking bookings: bookings, passengers and total quantity",
  })
  .input(z.object({ departureId: Id }))
  .output(
    z.array(
      z.object({
        addonId: z.string(),
        name: z.string(),
        unit: z.enum(ADDON_UNITS),
        dayNumber: z.int().nullable(),
        bookings: z.int(),
        passengers: z.int(),
        quantity: z.int(),
      }),
    ),
  )
  .handler(async ({ input, context: { tx } }) =>
    tx
      .select({
        addonId: addons.id,
        name: addons.name,
        unit: addons.unit,
        dayNumber: addons.dayNumber,
        bookings: countDistinct(bookingAddons.bookingId),
        passengers: countDistinct(bookingAddons.passengerId),
        quantity: sum(bookingAddons.quantity).mapWith(Number),
      })
      .from(bookingAddons)
      .innerJoin(bookings, eq(bookings.id, bookingAddons.bookingId))
      .innerJoin(addons, eq(addons.id, bookingAddons.addonId))
      .where(
        and(
          eq(bookings.departureId, input.departureId),
          inArray(bookings.status, [...SEAT_TAKING]),
        ),
      )
      .groupBy(addons.id)
      .orderBy(asc(addons.position), asc(addons.name)),
  );

export const addonProcedures = { list, get, create, addFromLibrary, update, remove, summary };
