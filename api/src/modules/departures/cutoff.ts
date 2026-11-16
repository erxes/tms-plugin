import type { Tx } from '#/db/client.ts';
import { hoursBefore, shiftDays } from '#/lib/days.ts';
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

export const movedCutoff = async (
  tx: Tx,
  { bookingCutoff: current }: { bookingCutoff: Date | null },
  given: Date | null | undefined,
  shift: number,
) =>
  shift && current && (given === undefined || sameMinute(given, current))
    ? shiftDays(current, shift, await timezoneOf(tx))
    : given;
