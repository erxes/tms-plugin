import { IconCalendarWeek, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input, Select, oneOf } from 'erxes-ui';
import { parseAsIsoDate, useQueryState } from 'nuqs';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryError } from '~/components/QueryError.tsx';
import { useDateRange } from '~/components/ReportPeriod.tsx';
import { Page } from '~/components/Page.tsx';
import { label } from '~/lib/format.ts';
import { pagesOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { type Week, WeekSchedule } from './WeekSchedule.tsx';

const TYPES = ['vehicle', 'guide', 'driver'] as const;

const ScheduleControls = ({
  week,
  changeWeek,
  type,
  changeType,
}: {
  week: Week | undefined;
  changeWeek: (day: string | null) => void;
  type: (typeof TYPES)[number] | undefined;
  changeType: (type: (typeof TYPES)[number] | undefined) => void;
}) => {
  const { t } = useTranslation('tms');
  const filterId = useId();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        aria-label={t('Previous week')}
        disabled={!week}
        onClick={() => week && changeWeek(week.previous)}
      >
        <IconChevronLeft />
        <span className="hidden sm:inline">{t('Previous week')}</span>
      </Button>
      <Button type="button" variant="outline" onClick={() => changeWeek(null)}>
        {t('This week')}
      </Button>
      <Button
        type="button"
        variant="outline"
        aria-label={t('Next week')}
        disabled={!week}
        onClick={() => week && changeWeek(week.next)}
      >
        <span className="hidden sm:inline">{t('Next week')}</span>
        <IconChevronRight />
      </Button>
      <div className="flex w-full items-center gap-2 sm:w-48">
        <label htmlFor={filterId} className="text-sm">
          {t('Type')}
        </label>
        <Select
          value={type ?? 'all'}
          onValueChange={(value) =>
            changeType(oneOf(TYPES, typeof value === 'string' ? value : null) ?? undefined)
          }
        >
          <Select.Trigger id={filterId} variant="bordered">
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

const WeekTitle = ({ from, to, timezone }: { from: string; to: string; timezone: string }) => (
  <h2 className="text-sm font-medium" aria-live="polite">
    {useDateRange({ from, to })} ({timezone})
  </h2>
);

export const ResourceSchedule = () => {
  const { t } = useTranslation('tms');
  const [picked, setPicked] = useQueryState('date', parseAsIsoDate);
  const [type, setType] = useState<(typeof TYPES)[number]>();
  const [search, setSearch] = useState('');
  const searchId = useId();
  const date = picked ? parseAsIsoDate.serialize(picked) : undefined;

  const query = useInfiniteQuery(
    orpc.assignments.week.infiniteOptions(
      pagesOf({ date, type, search: search.trim() || undefined, limit: 20 }),
    ),
  );

  const week = query.data?.pages[0];
  const from = week?.days[0]?.date;
  const until = week?.days.at(-1)?.date;

  return (
    <Page
      icon={IconCalendarWeek}
      crumbs={[{ label: t('Resources'), to: '/tms/resources' }, { label: t('Weekly schedule') }]}
    >
      <div className="flex min-w-0 flex-col gap-3 p-3">
        <ScheduleControls
          week={week}
          changeWeek={(next) => void setPicked(next ? new Date(next) : null)}
          type={type}
          changeType={setType}
        />
        <div className="flex max-w-sm flex-col gap-1">
          <label htmlFor={searchId} className="text-sm">
            {t('Search resources')}
          </label>
          <Input
            id={searchId}
            variant="bordered"
            type="search"
            maxLength={200}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {week && from && until && <WeekTitle from={from} to={until} timezone={week.timezone} />}
        <QueryError query={query} />
        {query.isPending && <output className="text-sm">{t('Checking assignments')}</output>}
        {week &&
          !week.items.length &&
          (search.trim() || type ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <p>{t('No matching resources')}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setType(undefined);
                }}
              >
                {t('Reset filters')}
              </Button>
            </div>
          ) : (
            <p className="text-sm">{t('No resources yet')}</p>
          ))}
        {week && query.data && week.items.length > 0 && (
          <WeekSchedule week={week} pages={query.data.pages} />
        )}
        {query.hasNextPage && !query.isFetchNextPageError && (
          <Button
            type="button"
            variant="outline"
            className="self-start"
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
