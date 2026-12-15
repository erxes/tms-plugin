import type { Tx } from '#/db/client.ts';
import { hoursBefore } from '#/lib/days.ts';
import { settingsOf, timezoneOf } from '../settings/settings.ts';

export const cutoffFor = async (
  tx: Tx,
  org: string,
  input: { startDate: string; departureTime?: string | null; bookingCutoff?: Date | null },
) => {
  if (input.bookingCutoff !== undefined) return input.bookingCutoff;

  const { salesCloseHours, timezone } = await settingsOf(tx, org);

  return salesCloseHours === null
    ? null
    : hoursBefore(input.startDate, input.departureTime ?? null, timezone, salesCloseHours);
};

const sameMinute = (a: Date | null, b: Date) =>
  a !== null && Math.floor(a.getTime() / 60_000) === Math.floor(b.getTime() / 60_000);

interface Leaves {
  startDate: string;
  departureTime: string | null;
}

/**
 * The cutoff after a reschedule keeps its distance before the departure, so a new day or time
 * moves it too. A new cutoff given with the change is kept as given.
 */
export const movedCutoff = async (
  tx: Tx,
  current: Leaves & { bookingCutoff: Date | null },
  given: Date | null | undefined,
  next: Leaves,
) => {
  const kept = current.bookingCutoff;

  if (!kept || (given !== undefined && !sameMinute(given, kept))) return given;

  const zone = await timezoneOf(tx);
  const from = hoursBefore(current.startDate, current.departureTime, zone, 0).getTime();
  const to = hoursBefore(next.startDate, next.departureTime, zone, 0).getTime();

  return from === to ? given : new Date(kept.getTime() + to - from);
};
