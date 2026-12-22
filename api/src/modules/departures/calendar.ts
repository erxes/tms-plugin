import { and, asc, count, gt, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { departureInChannel } from '../distribution/allocation.ts';
import { PERMISSIONS } from '#/core.ts';
import { departures } from '#/db/schema/catalog.ts';
import { dayIn } from '#/lib/days.ts';
import { timezoneOf } from '../settings/settings.ts';
import { reads } from '#/orpc.ts';
import { Day, Id } from '../shared.ts';

export const calendar = reads(PERMISSIONS.view)
  .route({
    summary:
      'Count departure starts by day for the requested month (default: the operator’s current month) and find the first start date after it',
  })
  .input(z.object({ date: Day.optional(), channelId: Id.optional() }))
  .output(
    z.object({
      today: Day,
      nextStartDate: Day.nullable(),
      days: z.array(z.object({ startDate: Day, count: z.int() })),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const today = dayIn(await timezoneOf(tx));
    const month = Temporal.PlainDate.from(input.date ?? today);
    const first = month.with({ day: 1 }).toString();
    const last = month.with({ day: month.daysInMonth }).toString();

    const scope = departureInChannel(tx, input.channelId);

    const days = await tx
      .select({ startDate: departures.startDate, count: count() })
      .from(departures)
      .where(and(scope, gte(departures.startDate, first), lte(departures.startDate, last)))
      .groupBy(departures.startDate)
      .orderBy(asc(departures.startDate));

    const [next] = await tx
      .select({ date: departures.startDate })
      .from(departures)
      .where(and(scope, gt(departures.startDate, last)))
      .orderBy(asc(departures.startDate))
      .limit(1);

    return { today, days, nextStartDate: next?.date ?? null };
  });
