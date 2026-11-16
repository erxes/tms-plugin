import type { Tx } from '#/db/client.ts';
import { hoursBefore, shiftDays } from '#/lib/days.ts';
import { settingsOf, timezoneOf } from '../settings/settings.ts';

/** Sales close where asked, else the Settings' hours before the start, else at the start. */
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

/** A rescheduled departure keeps its sales close the same time before the start. */
export const movedCutoff = async (
  tx: Tx,
  { bookingCutoff: current }: { bookingCutoff: Date | null },
  given: Date | null | undefined,
  shift: number,
) =>
  shift && current && (given === undefined || given?.getTime() === current.getTime())
    ? shiftDays(current, shift, await timezoneOf(tx))
    : given;
