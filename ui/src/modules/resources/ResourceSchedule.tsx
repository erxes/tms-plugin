import {
  IconCalendarWeek,
  IconCalendarCheck,
  IconChevronLeft,
  IconChevronRight,
  IconSearch,
} from '@tabler/icons-react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import {
  Button,
  Calendar,
  InputGroup,
  Popover,
  Select,
  Skeleton,
  oneOf,
  toIsoDay,
  useFormat,
  useMediaQuery,
} from 'erxes-ui';
import { parseAsIsoDate, parseAsStringLiteral, useQueryState } from 'nuqs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryError } from '~/components/QueryError.tsx';
import { Page } from '~/components/Page.tsx';
import { label, localDay } from '~/lib/format.ts';
import { useCalendarScroll } from '~/lib/useCalendarScroll.ts';
import { pagesOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { type Week, WeekSchedule } from './WeekSchedule.tsx';

const TYPES = ['vehicle', 'guide', 'driver'] as const;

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
      {!compact && <span className="text-xs text-muted-foreground">{week?.timezone}</span>}
    </div>
  );
};

const ResourceFilters = ({
  type,
  changeType,
  search,
  setSearch,
}: {
  type: (typeof TYPES)[number] | null;
  changeType: (value: (typeof TYPES)[number] | null) => void;
  search: string;
  setSearch: (value: string) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="grid w-full min-w-0 grid-cols-2 items-center gap-2 sm:flex sm:w-auto">
      <InputGroup className="max-w-56">
        <InputGroup.Addon>
          <IconSearch />
        </InputGroup.Addon>
        <InputGroup.Input
          type="search"
          aria-label={t('Search resources')}
          placeholder={t('Search resources')}
          maxLength={200}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </InputGroup>
      <div className="min-w-0 sm:w-40 sm:shrink-0">
        <Select
          value={type ?? 'all'}
          onValueChange={(value) =>
            changeType(oneOf(TYPES, typeof value === 'string' ? value : null) ?? null)
          }
        >
          <Select.Trigger aria-label={t('Type')} variant="bordered">
            <Select.Value>{type ? label(type) : t('All resources')}</Select.Value>
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">{t('All resources')}</Select.Item>
            {TYPES.map((value) => (
              <Select.Item key={value} value={value}>
                {label(value)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </div>
    </div>
  );
};

const EmptySchedule = ({ filtered, reset }: { filtered: boolean; reset: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
      <p>{filtered ? t('No matching resources') : t('No resources yet')}</p>
      {filtered && (
        <Button variant="outline" size="sm" onClick={reset}>
          {t('Reset filters')}
        </Button>
      )}
    </div>
  );
};

const useSchedule = (type: (typeof TYPES)[number] | null, search: string) => {
  const [picked, setPicked] = useQueryState('date', parseAsIsoDate);
  const date = picked ? parseAsIsoDate.serialize(picked) : undefined;

  const query = useInfiniteQuery({
    ...orpc.assignments.week.infiniteOptions(
      pagesOf({ date, type: type ?? undefined, search: search.trim() || undefined, limit: 20 }),
    ),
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

export const ResourceSchedule = () => {
  const { t } = useTranslation('tms');
  const [type, setType] = useQueryState('type', parseAsStringLiteral(TYPES));
  const [search, setSearch] = useState('');
  const { query, week, today, setGrid, navigation } = useSchedule(type, search);
  const filtered = Boolean(search.trim() || type);

  return (
    <Page
      icon={IconCalendarWeek}
      crumbs={[{ label: t('Resources'), to: '/tms/resources' }, { label: t('Weekly schedule') }]}
      bar={
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
          <WeekPicker week={week} {...navigation} />
          <ResourceFilters
            search={search}
            setSearch={setSearch}
            type={type}
            changeType={(value) => void setType(value)}
          />
        </div>
      }
    >
      <div className="flex h-full min-w-0 flex-col gap-3 p-3">
        <QueryError query={query} />
        {(query.isPending || query.isPlaceholderData) && (
          <div>
            <output className="sr-only">{t('Checking assignments')}</output>
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {week && !query.isPlaceholderData && !week.items.length && (
          <EmptySchedule
            filtered={filtered}
            reset={() => {
              setSearch('');
              void setType(null);
            }}
          />
        )}
        {week && query.data && !query.isPlaceholderData && week.items.length > 0 && (
          <WeekSchedule week={week} pages={query.data.pages} today={today} viewport={setGrid} />
        )}
        {!query.isPlaceholderData && query.hasNextPage && !query.isFetchNextPageError && (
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
      </div>
    </Page>
  );
};
