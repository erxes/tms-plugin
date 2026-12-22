import {
  IconCalendarMonth,
  IconChevronLeft,
  IconChevronRight,
  IconArrowBarToRight,
} from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  Button,
  Calendar,
  IconTip,
  Popover,
  RecordList,
  Separator,
  Skeleton,
  toIsoDay,
  useFormat,
  useMediaQuery,
} from 'erxes-ui';
import { parseAsIsoDate, useQueryState } from 'nuqs';
import { type Ref, useState } from 'react';
import type { ListLayout } from '~/components/ListPage.tsx';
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

const MonthDays = ({ date, counts, select, scope }: Controls) => {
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
        classNames={{ months: 'relative' }}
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
  scope: Scope;
  date: string;
  counts: Counts;
  select: (date: string) => void;
}

const MonthStep = ({
  date,
  select,
  offset,
}: Pick<Controls, 'date' | 'select'> & { offset: -1 | 1 }) => {
  const { t } = useTranslation('tms');
  const previous = offset === -1;

  return (
    <Button
      variant="ghost"
      tone="muted"
      size="icon"
      aria-label={previous ? t('Previous month') : t('Next month')}
      onClick={() => select(shiftMonth(date, offset))}
    >
      {previous ? <IconChevronLeft /> : <IconChevronRight />}
    </Button>
  );
};

type ToolbarProps = Omit<Controls, 'counts'> & { counts?: Counts };

const Toolbar = ({ date, counts, select, scope }: ToolbarProps) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);
  const compact = useMediaQuery('(max-width: 1023px)');
  const format = useFormat();
  const next = counts?.days.find((row) => row.startDate > date)?.startDate ?? counts?.nextStartDate;
  const nextLabel = next && t('Next departure · {{date}}', { date: formatDay(next) });

  const choose = (value: string) => {
    select(value);
    setOpen(false);
  };

  const jump = next && nextLabel && (
    <Button
      size={compact ? 'sm' : 'icon'}
      variant="ghost"
      tone={compact ? undefined : 'muted'}
      aria-label={nextLabel}
      onClick={() => choose(next)}
    >
      {compact && t('Next departure')}
      <IconArrowBarToRight />
    </Button>
  );

  const today = (
    <Button
      size="sm"
      variant="outline"
      disabled={!counts}
      onClick={() => counts && choose(counts.today)}
    >
      {t('Today')}
    </Button>
  );

  return (
    <>
      <fieldset className="flex items-center gap-0.5" aria-label={t('Calendar')}>
        {!compact && today}
        {!compact && <MonthStep date={date} select={choose} offset={-1} />}
        <Popover open={open} onOpenChange={setOpen}>
          <Popover.Trigger render={<Button variant="ghost" size="sm" />}>
            <IconCalendarMonth />
            <span className="sr-only">{t('Choose date')}</span>
            <span aria-live="polite">
              {format.date(
                date,
                compact ? t('short-month-format', 'MMM yyyy') : t('month-year-format', 'LLLL yyyy'),
              )}
            </span>
          </Popover.Trigger>
          <Popover.Content
            align={compact ? 'end' : 'center'}
            variant="flush"
            collisionPadding={8}
            className="w-auto"
          >
            {counts && <MonthDays date={date} counts={counts} scope={scope} select={choose} />}
            {compact && (
              <div className="flex items-center justify-between gap-1 border-t p-2">
                {today}
                {jump}
              </div>
            )}
            <div className="flex flex-col gap-1 border-t px-3 py-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-1.5 rounded-full bg-current" />
                {t('Days with departures')}
              </span>
              {!compact && <span>{t('Shift + scroll to move between days')}</span>}
            </div>
          </Popover.Content>
        </Popover>
        {!compact && <MonthStep date={date} select={choose} offset={1} />}
        {!compact && jump && nextLabel && <IconTip label={nextLabel}>{jump}</IconTip>}
      </fieldset>
      <Separator.Inline />
    </>
  );
};

const Schedule = ({
  date,
  counts,
  select,
  scope,
  viewport,
}: Controls & { viewport: Ref<HTMLElement> }) => {
  const { t } = useTranslation('tms');
  const { from, to, days } = monthOf(date);

  const query = useInfiniteQuery({
    ...orpc.departures.list.infiniteOptions(
      pagesOf({ ...scope, startsFrom: from, to, limit: 200 }),
    ),
    refetchInterval: 60_000,
  });

  const rows = rowsOf(query.data);

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 p-3" aria-label={t('Calendar')}>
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
            viewport={viewport}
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

export const DepartureCalendar = ({
  fields,
  layout,
}: {
  fields: readonly { path: string }[];
  layout: ListLayout;
}) => {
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

  const { setGrid, choose } = useMonthScroll(date, (value) => void setPicked(new Date(value)));

  if (counts.error)
    return layout({
      content: (
        <div className="p-3">
          <ErrorText error={counts.error} />
          <Button variant="ghost" onClick={() => void counts.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ),
    });

  const data = counts.data;

  return layout({
    count: data?.days.reduce((sum, day) => sum + day.count, 0),
    controls: date && <Toolbar date={date} scope={scope} counts={data} select={choose} />,
    content:
      date && data ? (
        <Schedule date={date} scope={scope} counts={data} select={choose} viewport={setGrid} />
      ) : (
        <Skeleton className="m-3 h-64" />
      ),
  });
};
