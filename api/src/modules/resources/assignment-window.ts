import { and, gt, isNull, lt } from 'drizzle-orm';
import { assignments } from '#/db/schema/operations.ts';
import { endOfDay, startOfDay } from '#/lib/days.ts';
import { z } from 'zod';
import { conflict, refuse } from '../shared.ts';

export interface AssignmentWindow {
  startsAt: Date;
  endsAt: Date;
}

export const assignmentWindow = (
  departure: { startDate: string; endDate: string },
  zone: string,
  input: Partial<AssignmentWindow>,
) => {
  const startsAt = input.startsAt ?? startOfDay(departure.startDate, zone);
  const endsAt = input.endsAt ?? endOfDay(departure.endDate, zone);

  if (startsAt >= endsAt) throw conflict('An assignment ends after it starts');

  return { startsAt, endsAt };
};

/** Active assignments hold a resource over a half-open window. */
export const activeAssignmentsIn = ({ startsAt, endsAt }: AssignmentWindow) =>
  and(
    lt(assignments.startsAt, endsAt),
    gt(assignments.endsAt, startsAt),
    isNull(assignments.freedAt),
  );

const asLocal = (instant: Date, timezone: string) =>
  Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timezone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'minute' });

export const localWindow = ({ startsAt, endsAt }: AssignmentWindow, timezone: string) => ({
  startsLocal: asLocal(startsAt, timezone),
  endsLocal: asLocal(endsAt, timezone),
});

export const LocalTime = z.iso
  .datetime({ local: true, precision: -1 })
  .refine((time) => !time.endsWith('Z'));

export const localInstant = (time: string, zone: string) => {
  try {
    const local = Temporal.PlainDateTime.from(time);

    return new Date(local.toZonedDateTime(zone, { disambiguation: 'reject' }).epochMilliseconds);
  } catch (cause) {
    throw refuse(
      'BAD_REQUEST',
      'Choose a time that occurs once in {{timezone}}',
      { timezone: zone },
      { cause },
    );
  }
};
