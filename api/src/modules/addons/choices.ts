import { inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { addons } from '#/db/schema/addons.ts';
import { conflict, found, Id } from '../shared.ts';
import { addonColumns, addonLines, type AddonRow, checkTake, saveTaken } from './model.ts';

/** An add-on chosen with a new booking; a per-passenger one names the passenger by their place in `passengers`, from 0. */
export const AddonChoice = z.object({
  addonId: Id,
  quantity: z.int().min(1).max(10_000).default(1),
  passengerIndex: z.int().min(0).max(499).nullable().default(null),
});

type Choice = z.infer<typeof AddonChoice>;

interface Chosen {
  choice: Choice;
  addon: AddonRow;
}

/** Checks the add-ons chosen for a new booking of `tourId` and prices them at today's prices. */
export const choicesOf = async (
  tx: Tx,
  tourId: string,
  choices: Choice[],
  passengerCount: number,
) => {
  const ids = [...new Set(choices.map((choice) => choice.addonId))];

  const catalogue = ids.length
    ? await tx.select(addonColumns).from(addons).where(inArray(addons.id, ids))
    : [];

  const byId = new Map(catalogue.map((addon) => [addon.id, addon]));

  const chosen: Chosen[] = choices.map((choice) => {
    const addon = found(byId.get(choice.addonId), 'No such add-on');

    checkTake(addon, tourId, {
      forPassenger: choice.passengerIndex !== null,
      quantity: choice.quantity,
    });

    if (choice.passengerIndex !== null && choice.passengerIndex >= passengerCount) {
      throw conflict('{{name}} is for passenger {{index}}, and the booking has {{count}}', {
        name: addon.name,
        index: choice.passengerIndex,
        count: passengerCount,
      });
    }

    return { choice, addon };
  });

  const lines = addonLines(
    chosen.map(({ choice, addon }) => ({
      addonId: addon.id,
      name: addon.name,
      unitPrice: addon.price,
      quantity: choice.quantity,
    })),
  );

  return { chosen, lines };
};

/** Saves a new booking's chosen add-ons, once its passengers (in the order they were given) are saved. */
export const saveChoices = (
  tx: Tx,
  booking: { orgId: string; id: string },
  chosen: Chosen[],
  passengerIds: string[],
) =>
  saveTaken(
    tx,
    chosen.map(({ choice, addon }) => ({
      orgId: booking.orgId,
      bookingId: booking.id,
      addonId: addon.id,
      passengerId:
        choice.passengerIndex === null ? null : (passengerIds[choice.passengerIndex] ?? null),
      name: addon.name,
      unit: addon.unit,
      unitPrice: addon.price,
      quantity: choice.quantity,
    })),
  );
