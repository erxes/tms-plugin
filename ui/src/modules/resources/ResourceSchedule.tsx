import { IconCalendarWeek, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Select, oneOf } from 'erxes-ui';
import { parseAsIsoDate, useQueryState } from 'nuqs';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText, Page } from '~/components/Page.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, label, scheduledTime } from '~/lib/format.ts';
import { pagesOf } from '~/lib/paging.ts';
import { DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const TYPES = ['vehicle', 'guide', 'driver'] as const;

type Week = Outputs['assignments']['week'];

type Scheduled = Week['assignments'][number];

const AssignmentCard = ({
  assignment,
  date,
}: {
  assignment: Scheduled;
  date: Week['days'][number];
}) => (
  <div className="rounded border bg-muted/40 px-2 py-1">
    <RecordLink contentType={DEPARTURE} contentId={assignment.departureId}>
      {assignment.departureCode}
    </RecordLink>
    <div
      className="text-xs text-muted-foreground tabular-nums"
      title={`${scheduledTime(assignment.startsLocal)} – ${scheduledTime(assignment.endsLocal)}`}
    >
      {assignment.startsAt < date.startsAt ? '00:00' : assignment.startsLocal.slice(11, 16)} –{' '}
      {assignment.endsAt >= date.endsAt ? '24:00' : assignment.endsLocal.slice(11, 16)}
    </div>
  </div>
);

const WeekTable = ({ week, pages }: { week: Week; pages: Week[] }) => {
  const { t } = useTranslation('tms');

  const grouped = Map.groupBy(
    pages.flatMap((page) => page.assignments),
    (row) => row.resourceId,
  );

  return (
    <section aria-label={t('Weekly schedule')} className="overflow-x-auto rounded-md border">
      <table className="w-full min-w-224 table-fixed text-sm">
        <caption className="sr-only">{t('Departure assignments by resource and day')}</caption>
        <thead className="border-b bg-muted/40 text-left">
          <tr>
            <th scope="col" className="w-36 p-2">
              {t('Resource')}
            </th>
            {week.days.map((date) => (
              <th scope="col" key={date.date} className="p-2">
                {day(date.date)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {pages
            .flatMap((page) => page.items)
            .map((resource) => (
              <tr key={resource.id}>
                <th
                  scope="row"
                  className="bg-background p-2 text-left align-top font-medium break-words"
                >
                  {resource.name}
                  <span className="block text-xs text-muted-foreground">
                    {label(resource.type)}
                  </span>
                </th>
                {week.days.map((date) => (
                  <td key={date.date} className="space-y-1 border-l p-1 align-top">
                    {grouped
                      .get(resource.id)
                      ?.filter(
                        (assignment) =>
                          assignment.startsAt < date.endsAt && assignment.endsAt > date.startsAt,
                      )
                      .map((assignment) => (
                        <AssignmentCard key={assignment.id} assignment={assignment} date={date} />
                      ))}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
};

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
        disabled={!week}
        onClick={() => week && changeWeek(week.previous)}
      >
        <IconChevronLeft />
        {t('Previous week')}
      </Button>
      <Button type="button" variant="outline" onClick={() => changeWeek(null)}>
        {t('This week')}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={!week}
        onClick={() => week && changeWeek(week.next)}
      >
        {t('Next week')}
        <IconChevronRight />
      </Button>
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
  );
};

export const ResourceSchedule = () => {
  const { t } = useTranslation('tms');
  const [picked, setPicked] = useQueryState('date', parseAsIsoDate);
  const [type, setType] = useState<(typeof TYPES)[number]>();
  const date = picked ? parseAsIsoDate.serialize(picked) : undefined;

  const query = useInfiniteQuery(
    orpc.assignments.week.infiniteOptions(pagesOf({ date, type, limit: 20 })),
  );

  const week = query.data?.pages[0];
  const from = week?.days[0]?.date;
  const until = week?.days.at(-1)?.date;

  return (
    <Page
      icon={IconCalendarWeek}
      crumbs={[{ label: t('Resources'), to: '/tms/resources' }, { label: t('Weekly schedule') }]}
    >
      <div className="flex flex-col gap-3 p-3">
        <ScheduleControls
          week={week}
          changeWeek={(next) => void setPicked(next ? new Date(next) : null)}
          type={type}
          changeType={setType}
        />
        {week && from && until && (
          <h2 className="text-sm font-semibold" aria-live="polite">
            {day(from)} – {day(until)} ({week.timezone})
          </h2>
        )}
        <ErrorText error={query.error} />
        {query.isPending && <output className="text-sm">{t('Checking assignments')}</output>}
        {week && !week.items.length && <p className="text-sm">{t('No resources yet')}</p>}
        {week && query.data && week.items.length > 0 && (
          <WeekTable week={week} pages={query.data.pages} />
        )}
        {query.hasNextPage && (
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
