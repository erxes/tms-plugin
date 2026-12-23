import { and, asc, count, eq, gt, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { DepartureScope, departureScope } from './listFields.ts';
import { PERMISSIONS } from '#/core.ts';
import { departures, tours } from '#/db/schema/catalog.ts';
import { dateTimeIn } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { reads } from '#/orpc.ts';
import { Day, TimeOfDay } from '../shared.ts';

export const calendar = reads(PERMISSIONS.view)
  .route({
    summary:
      'Count departure starts by day for the requested month (default: the operator’s current month) and find the first start date after it',
  })
  .input(DepartureScope.extend({ date: Day.optional() }))
  .output(
    z.object({
      today: Day,
      localTime: TimeOfDay,
      nextStartDate: Day.nullable(),
      days: z.array(z.object({ startDate: Day, count: z.int() })),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const now = dateTimeIn(new Date(), await timezoneOf(tx));
    const today = now.slice(0, 10);
    const localTime = now.slice(11);
    const month = Temporal.PlainDate.from(input.date ?? today);
    const first = month.with({ day: 1 }).toString();
    const last = month.with({ day: month.daysInMonth }).toString();

    const scope = departureScope(tx, input, member.userId);

    const days = await tx
      .select({ startDate: departures.startDate, count: count() })
      .from(departures)
      .leftJoin(tours, eq(tours.id, departures.tourId))
      .where(and(scope, gte(departures.startDate, first), lte(departures.startDate, last)))
      .groupBy(departures.startDate)
      .orderBy(asc(departures.startDate));

    const [next] = await tx
      .select({ date: departures.startDate })
      .from(departures)
      .leftJoin(tours, eq(tours.id, departures.tourId))
      .where(and(scope, gt(departures.startDate, last)))
      .orderBy(asc(departures.startDate))
      .limit(1);

    return { today, localTime, days, nextStartDate: next?.date ?? null };
  });
