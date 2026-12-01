import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { bookingAddons } from '#/db/schema/addons.ts';
import { passengers } from '#/db/schema/bookings.ts';
import { departures } from '#/db/schema/catalog.ts';
import { writes } from '#/orpc.ts';
import { lockBooking, reprice } from '../bookings/model.ts';
import { CHANGEABLE } from '../bookings/passengers.ts';
import { conflict, found, Id } from '../shared.ts';
import { checkTake, loadAddon, saveTaken, TakenAddon } from './model.ts';

/** The booking, locked, when its add-ons may change, with its departure's first day for repricing. */
const lockForAddons = async (tx: Tx, bookingId: string) => {
  const booking = await lockBooking(tx, bookingId);

  if (!CHANGEABLE.has(booking.status)) {
    throw conflict("Add-ons of a {{status}} booking can't change", { status: booking.status });
  }

  const [departure] = await tx
    .select({ startDate: departures.startDate })
    .from(departures)
    .where(eq(departures.id, booking.departureId));

  return { booking, startDate: found(departure, 'No such departure').startDate };
};

const checkPassenger = async (tx: Tx, bookingId: string, passengerId: string | null) => {
  if (!passengerId) return;

  const [passenger] = await tx
    .select({ bookingId: passengers.bookingId })
    .from(passengers)
    .where(eq(passengers.id, passengerId));

  if (passenger?.bookingId !== bookingId) throw conflict('That passenger is not on this booking');
};

const add = writes(PERMISSIONS.bookingManage)
  .route({
    summary:
      "Add one of the tour's add-ons to a booking at today's price, for one passenger when it is priced per passenger; reprices the booking and its unpaid schedule",
  })
  .input(
    z.object({
      bookingId: Id,
      addonId: Id,
      passengerId: Id.nullable().default(null),
      quantity: z.int().min(1).max(10_000).default(1),
    }),
  )
  .output(TakenAddon)
  .handler(async ({ input, context: { tx, member } }) => {
    const { booking, startDate } = await lockForAddons(tx, input.bookingId);
    const addon = await loadAddon(tx, input.addonId);

    checkTake(addon, booking.tourId, {
      forPassenger: input.passengerId !== null,
      quantity: input.quantity,
    });
    await checkPassenger(tx, booking.id, input.passengerId);

    const [taken] = await saveTaken(tx, [
      {
        orgId: member.orgId,
        bookingId: booking.id,
        addonId: addon.id,
        passengerId: input.passengerId,
        name: addon.name,
        unit: addon.unit,
        unitPrice: addon.price,
        quantity: input.quantity,
      },
    ]);

    await reprice(tx, booking, startDate);

    return { ...found(taken, 'The add-on was not saved'), dayNumber: addon.dayNumber };
  });

const remove = writes(PERMISSIONS.bookingManage)
  .route({ summary: 'Take an add-on off a booking; reprices the booking and its unpaid schedule' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx } }) => {
    const [current] = await tx
      .select({ bookingId: bookingAddons.bookingId })
      .from(bookingAddons)
      .where(eq(bookingAddons.id, input.id));

    const { booking, startDate } = await lockForAddons(
      tx,
      found(current, 'No such booking add-on').bookingId,
    );

    await tx.delete(bookingAddons).where(eq(bookingAddons.id, input.id));
    await reprice(tx, booking, startDate);

    return { id: input.id };
  });

export const bookingAddonProcedures = { add, remove };
