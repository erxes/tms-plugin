import {
  IconCalendarMonth,
  IconChevronLeft,
  IconChevronRight,
  IconArrowRight,
} from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, Calendar, Popover, RecordList, Skeleton, toIsoDay, useFormat } from 'erxes-ui';
import { parseAsIsoDate, useQueryState } from 'nuqs';
import { useState } from 'react';
import { useChannel } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { ListQueryError } from '~/components/ListQueryError.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { day as formatDay } from '~/lib/format.ts';
import { useListFilter } from '~/lib/listFilter.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { useMonthScroll } from './useMonthScroll.ts';
import { DepartureMonth } from './DepartureMonth.tsx';

type Counts = Outputs['departures']['calendar'];

type Scope = Inputs['departures']['calendar'];

const localDay = (date: string) => new Date(`${date}T12:00:00`);

const shiftMonth = (date: string, offset: number) => {
  const result = localDay(date);
  result.setMonth(result.getMonth() + offset, 1);

  return toIsoDay(result);
};

const monthOf = (date: string) => {
  const first = localDay(date);
  first.setDate(1);
  const from = toIsoDay(first);
  first.setMonth(first.getMonth() + 1, 0);
  const to = toIsoDay(first);

  const days = Array.from(
    { length: first.getDate() },
    (_, index) => from.slice(0, 8) + String(index + 1).padStart(2, '0'),
  );

  return { from, to, days };
};

const MonthDays = ({ date, counts, select, scope }: Controls & { scope: Scope }) => {
  const { t } = useTranslation('tms');
  const format = useFormat();
  const [month, browse] = useState(() => localDay(date));
  const other = toIsoDay(month).slice(0, 7) !== date.slice(0, 7);

  const marks = useQuery({
    ...orpc.departures.calendar.queryOptions({ input: { ...scope, date: toIsoDay(month) } }),
    enabled: other,
  });

  const starts = new Map(
    (other ? marks.data : counts)?.days.map((row) => [row.startDate, row.count]),
  );

  return (
    <>
      {other && <ErrorText error={marks.error} />}
      <Calendar
        mode="single"
        weekStartsOn={1}
        required
        selected={localDay(date)}
        today={localDay(counts.today)}
        month={month}
        onSelect={(value) => select(toIsoDay(value))}
        onMonthChange={browse}
        captionLayout="label"
        formatters={{
          formatCaption: (day) => format.date(day, t('month-year-format', 'LLLL yyyy')),
          formatDay: (day) => {
            const number = format.number(day.getDate());

            return starts.has(toIsoDay(day)) ? `${number} •` : number;
          },
        }}
        labels={{
          labelDayButton: (day) => {
            const count = starts.get(toIsoDay(day));
            const label = format.date(day, 'PPPP');

            return count ? t('{{date}}, departures: {{count}}', { date: label, count }) : label;
          },
        }}
      />
    </>
  );
};

interface Controls {
  date: string;
  counts: Counts;
  select: (date: string) => void;
}

const Toolbar = ({
  date,
  counts,
  select,
  scope,
  total,
}: Controls & { scope: Scope; total?: number }) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);
  const format = useFormat();
  const next = counts.days.find((row) => row.startDate > date)?.startDate ?? counts.nextStartDate;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => select(counts.today)}>
        {t('Today')}
      </Button>
      <div className="flex items-center rounded-md border">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('Previous month')}
          onClick={() => select(shiftMonth(date, -1))}
        >
          <IconChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('Next month')}
          onClick={() => select(shiftMonth(date, 1))}
        >
          <IconChevronRight />
        </Button>
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <Popover.Trigger render={<Button variant="ghost" />}>
          <IconCalendarMonth />
          <span className="sr-only">{t('Choose date')}</span>
          <span aria-live="polite">{format.date(date, t('month-year-format', 'LLLL yyyy'))}</span>
        </Popover.Trigger>
        <Popover.Content align="start" className="w-auto">
          <MonthDays
            date={date}
            counts={counts}
            scope={scope}
            select={(value) => {
              select(value);
              setOpen(false);
            }}
          />
          <div className="flex items-center gap-1.5 border-t px-3 py-2 text-xs text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-current" />
            {t('Days with departures')}
          </div>
        </Popover.Content>
      </Popover>
      {total !== undefined && (
        <span className="text-xs text-muted-foreground">
          {t('{{count}} departures', { count: total })}
        </span>
      )}
      <span className="hidden text-xs text-muted-foreground lg:inline">
        {t('Shift + scroll to move between days')}
      </span>
      {next && (
        <Button variant="ghost" className="ml-auto" onClick={() => select(next)}>
          {t('Next departure · {{date}}', { date: formatDay(next) })}
          <IconArrowRight />
        </Button>
      )}
    </div>
  );
};

const Schedule = ({ date, counts, select, scope }: Controls & { scope: Scope }) => {
  const { t } = useTranslation('tms');
  const { from, to, days } = monthOf(date);
  const { setGrid, choose } = useMonthScroll(date, select);

  const query = useInfiniteQuery({
    ...orpc.departures.list.infiniteOptions(
      pagesOf({ ...scope, startsFrom: from, to, limit: 200 }),
    ),
    refetchInterval: 60_000,
  });

  const rows = rowsOf(query.data);

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 p-3" aria-label={t('Calendar')}>
      <Toolbar
        total={query.data && !query.hasNextPage ? rows.length : undefined}
        scope={scope}
        date={date}
        counts={counts}
        select={choose}
      />
      <ListQueryError query={query} />
      {query.hasNextPage && !query.error && (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
      {query.isPending && <Skeleton className="min-h-64 flex-1" />}
      {query.data && !rows.length && (
        <output className="text-sm text-muted-foreground">
          {t('No departures start this month.')}
        </output>
      )}
      {query.data && (
        <RecordList.Provider listId={JSON.stringify([from, scope])}>
          <DepartureMonth
            viewport={setGrid}
            rows={rows}
            days={days}
            today={counts.today}
            localTime={counts.localTime}
            date={date}
            select={select}
          />
        </RecordList.Provider>
      )}
    </section>
  );
};

export const DepartureCalendar = ({ fields }: { fields: readonly { path: string }[] }) => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();
  const [picked, setPicked] = useQueryState('date', parseAsIsoDate);
  const scope = { ...useListFilter(fields), channelId: channel ?? undefined };
  const requested = picked ? parseAsIsoDate.serialize(picked) : undefined;

  const month = requested && `${requested.slice(0, 7)}-01`;

  const counts = useQuery({
    ...orpc.departures.calendar.queryOptions({ input: { ...scope, date: month } }),
    refetchInterval: 60_000,
  });

  const date = requested ?? counts.data?.today;

  if (counts.error)
    return (
      <div className="p-3">
        <ErrorText error={counts.error} />
        <Button variant="ghost" onClick={() => void counts.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    );

  return date && counts.data ? (
    <Schedule
      date={date}
      scope={scope}
      counts={counts.data}
      select={(value) => void setPicked(new Date(value))}
    />
  ) : (
    <Skeleton className="m-3 h-64" />
  );
};
