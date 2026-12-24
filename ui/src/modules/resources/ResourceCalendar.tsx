import {
  IconCalendarWeek,
  IconCalendarCheck,
  IconChevronLeft,
  IconChevronRight,
} from '@tabler/icons-react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import {
  Button,
  Calendar,
  Popover,
  Separator,
  Skeleton,
  toIsoDay,
  useFormat,
  useMediaQuery,
} from 'erxes-ui';
import { parseAsIsoDate, useQueryState } from 'nuqs';
import { type ComponentProps, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ListEmpty } from '~/components/ListEmpty.tsx';
import type { ListLayout } from '~/components/ListPage.tsx';
import { QueryError } from '~/components/QueryError.tsx';
import { localDay } from '~/lib/format.ts';
import { useCalendarScroll } from '~/lib/useCalendarScroll.ts';
import { useListFilter } from '~/lib/listFilter.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { type Week, WeekSchedule } from './WeekSchedule.tsx';

const WeekRange = ({ from, to, compact }: { from: string; to: string; compact: boolean }) => {
  const format = useFormat();
  const { i18n } = useTranslation('tms');
  const sameYear = from.slice(0, 4) === to.slice(0, 4);

  if (compact || i18n.language.startsWith('mn'))
    return `${format.date(from, 'yyyy.MM.dd')} – ${format.date(to, sameYear ? 'MM.dd' : 'yyyy.MM.dd')}`;

  return `${format.date(from, sameYear ? 'MMM d' : 'MMM d, yyyy')} – ${format.date(to, 'MMM d, yyyy')}`;
};

interface Navigation {
  week: Week | undefined;
  date: string | undefined;
  choose: (value: string) => void;
}

const WeekJump = ({ week, date, choose, compact }: Navigation & { compact: boolean }) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);
  const format = useFormat();
  const from = week?.days[0]?.date;
  const to = week?.days.at(-1)?.date;
  const selected = date ?? from;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button variant="ghost" size="sm" disabled={!from || !to} />}>
        <IconCalendarWeek />
        <span className="sr-only">{t('Choose date')}</span>
        <span aria-live="polite">
          {from && to ? <WeekRange from={from} to={to} compact={compact} /> : t('Weekly schedule')}
        </span>
      </Popover.Trigger>
      <Popover.Content variant="flush" className="w-auto" collisionPadding={8}>
        {selected && (
          <Calendar
            mode="single"
            weekStartsOn={1}
            required
            selected={localDay(selected)}
            defaultMonth={localDay(selected)}
            captionLayout="label"
            classNames={{ months: 'relative' }}
            formatters={{
              formatCaption: (month) => format.date(month, t('month-year-format', 'LLLL yyyy')),
            }}
            onSelect={(value) => {
              choose(toIsoDay(value));
              setOpen(false);
            }}
          />
        )}
        <div className="border-t p-2 text-center text-xs text-muted-foreground">
          {week?.timezone}
        </div>
      </Popover.Content>
    </Popover>
  );
};

const WeekPicker = ({ week, date, choose, reset }: Navigation & { reset: () => void }) => {
  const { t } = useTranslation('tms');
  const compact = useMediaQuery('(max-width: 639px)');

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <Button
        size={compact ? 'icon' : 'sm'}
        variant="outline"
        onClick={reset}
        aria-label={t('This week')}
        title={t('This week')}
      >
        {compact ? <IconCalendarCheck /> : t('This week')}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        aria-label={t('Previous week')}
        disabled={!week}
        onClick={() => week && choose(week.previous)}
      >
        <IconChevronLeft />
      </Button>
      <WeekJump week={week} date={date} choose={choose} compact={compact} />
      <Button
        size="icon"
        variant="ghost"
        aria-label={t('Next week')}
        disabled={!week}
        onClick={() => week && choose(week.next)}
      >
        <IconChevronRight />
      </Button>
    </div>
  );
};

const useSchedule = (scope: ReturnType<typeof useListFilter>) => {
  const [picked, setPicked] = useQueryState('date', parseAsIsoDate);
  const date = picked ? parseAsIsoDate.serialize(picked) : undefined;

  const query = useInfiniteQuery({
    ...orpc.assignments.week.infiniteOptions(pagesOf({ ...scope, date, limit: 20 })),
    placeholderData: keepPreviousData,
  });

  const week = query.data?.pages[0];

  const today = week?.days.find(
    (day) =>
      day.startsAt.getTime() <= query.dataUpdatedAt && query.dataUpdatedAt < day.endsAt.getTime(),
  )?.date;

  const current = date ?? today;

  const { setGrid, choose } = useCalendarScroll(
    current,
    (value) => void setPicked(new Date(value)),
  );

  const reset = () => {
    if (today && current === today) choose(today);
    void setPicked(null);
  };

  return { query, week, today, setGrid, navigation: { date: current, choose, reset } };
};

type Schedule = ReturnType<typeof useSchedule>;

const Weeks = ({ query, week, today, setGrid }: Omit<Schedule, 'navigation'>) => {
  const { t } = useTranslation('tms');

  if (query.isPending || query.isPlaceholderData)
    return (
      <div>
        <output className="sr-only">{t('Checking assignments')}</output>
        <Skeleton className="h-16 w-full" />
      </div>
    );

  return (
    <>
      {week && week.items.length > 0 && (
        <WeekSchedule
          week={week}
          pages={query.data?.pages ?? []}
          today={today}
          viewport={setGrid}
        />
      )}
      {query.hasNextPage && !query.isFetchNextPageError && (
        <Button
          type="button"
          variant="outline"
          className="shrink-0 self-center"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('Load more')}
        </Button>
      )}
    </>
  );
};

/** The resources list as a week: who and what is assigned or unavailable each day. */
export const ResourceCalendar = ({
  spec,
  layout,
}: {
  spec: ComponentProps<typeof ListEmpty>['spec'] & { fields: readonly { path: string }[] };
  layout: ListLayout;
}) => {
  const compact = useMediaQuery('(max-width: 1023px)');
  const { navigation, ...schedule } = useSchedule(useListFilter(spec.fields));
  const { query, week } = schedule;
  const picker = <WeekPicker week={week} {...navigation} />;

  return layout({
    count: query.isPending ? undefined : rowsOf(query.data).length,
    capped: query.hasNextPage,
    controls: !compact && (
      <>
        {picker}
        <Separator.Inline />
      </>
    ),
    content: (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        {compact && picker}
        <QueryError query={query} />
        <Weeks {...schedule} />
        {week && !query.isPlaceholderData && !week.items.length && (
          <ListEmpty spec={spec} add={null} />
        )}
      </div>
    ),
  });
};
