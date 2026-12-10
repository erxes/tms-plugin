import { z } from 'zod';

const isZone = (zone: string) => {
  try {
    return Temporal.Now.zonedDateTimeISO(zone).timeZoneId.length > 0;
  } catch {
    return false;
  }
};

export const TimeZone = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(isZone, 'an IANA time zone such as Asia/Ulaanbaatar');

const zoned = (instant: Date, zone: string) =>
  Temporal.Instant.fromEpochMilliseconds(instant.getTime()).toZonedDateTimeISO(zone);

export const hourIn = (zone: string, instant: Date = new Date()) => zoned(instant, zone).hour;

export const dayIn = (zone: string, instant: Date = new Date()) =>
  zoned(instant, zone).toPlainDate().toString();

export const dateTimeIn = (instant: Date, zone: string) =>
  zoned(instant, zone).toPlainDateTime().toString({ smallestUnit: 'minute' });

export const addDays = (day: string, days: number) =>
  Temporal.PlainDate.from(day).add({ days }).toString();

export const daysBetween = (from: string, to: string) =>
  Temporal.PlainDate.from(from).until(to, { largestUnit: 'days' }).days;

export const startOfDay = (day: string, zone: string) =>
  new Date(Temporal.PlainDate.from(day).toZonedDateTime(zone).epochMilliseconds);

export const endOfDay = (day: string, zone: string) =>
  new Date(startOfDay(addDays(day, 1), zone).getTime() - 1000);

export const shiftDays = (instant: Date, days: number, zone: string) =>
  new Date(zoned(instant, zone).add({ days }).epochMilliseconds);

export const hoursBefore = (day: string, time: string | null, zone: string, hours: number) =>
  new Date(
    Temporal.PlainDate.from(day)
      .toPlainDateTime(time ?? '00:00')
      .toZonedDateTime(zone)
      .subtract({ hours }).epochMilliseconds,
  );
