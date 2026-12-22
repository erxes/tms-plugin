import {
  IconCalendarMonth,
  IconChevronLeft,
  IconChevronRight,
  IconPlus,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Calendar,
  PageSubHeader,
  Skeleton,
  toIsoDay,
  useFormat,
  useOpenRecord,
} from 'erxes-ui';
import { parseAsIsoDate, useQueryState } from 'nuqs';
import { useChannel } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { ErrorText, Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { DepartureAgenda } from './DepartureAgenda.tsx';

const MonthDays = ({
  selected,
  today,
  starts,
  select,
}: {
  selected: Date;
  today?: Date;
  starts: Map<string, number>;
  select: (day: Date) => void;
}) => {
  const { t } = useTranslation('tms');
  const format = useFormat();

  return (
    <Calendar
      mode="single"
      required
      selected={selected}
      today={today}
      month={selected}
      onSelect={select}
      onMonthChange={select}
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
  );
};

/** As PMS's calendar toolbar: back and forward a day, then Today. */
const DayToolbar = ({
  onShift,
  onToday,
}: {
  onShift: (days: number) => void;
  onToday: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <PageSubHeader className="flex-wrap items-center">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-md border">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Previous day')}
            onClick={() => onShift(-1)}
          >
            <IconChevronLeft />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t('Next day')} onClick={() => onShift(1)}>
            <IconChevronRight />
          </Button>
        </div>
        <Button variant="outline" onClick={onToday}>
          {t('Today')}
        </Button>
      </div>
    </PageSubHeader>
  );
};

/** The page's one primary action, as PMS's calendar puts New reservation in its header. */
const NewDeparture = () => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { openNew } = useOpenRecord();

  if (readOnly || !can('tms.departure.manage')) return null;

  return (
    <Button onClick={() => openNew(DEPARTURE)}>
      <IconPlus />
      {t('New departure')}
    </Button>
  );
};

export const DepartureCalendar = () => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();
  const [picked, setPicked] = useQueryState('date', parseAsIsoDate);
  // nuqs represents a date-only URL at UTC midnight. The calendar uses local days.
  const requested = picked ? parseAsIsoDate.serialize(picked) : undefined;
  const month = requested && `${requested.slice(0, 7)}-01`;

  const counts = useQuery({
    ...orpc.departures.calendar.queryOptions({
      input: { date: month, channelId: channel ?? undefined },
    }),
    refetchInterval: 60_000,
  });

  const date = requested ?? counts.data?.today;
  const selected = date ? new Date(`${date}T12:00:00`) : undefined;
  const today = counts.data && new Date(`${counts.data.today}T12:00:00`);
  const starts = new Map(counts.data?.days.map((row) => [row.startDate, row.count]));

  const nextDate =
    date &&
    (counts.data?.days.find((day) => day.startDate > date)?.startDate ??
      counts.data?.nextStartDate);

  const select = (day: Date) => void setPicked(new Date(toIsoDay(day)));

  const shift = (days: number) => {
    if (!selected) return;

    const day = new Date(selected);

    day.setDate(day.getDate() + days);
    select(day);
  };

  return (
    <Page
      icon={IconCalendarMonth}
      crumbs={[{ label: t('Departure calendar') }]}
      actions={<NewDeparture />}
      bar={<DayToolbar onShift={shift} onToday={() => void setPicked(null)} />}
    >
      <div className="flex flex-col items-stretch gap-4 p-3 sm:p-4 lg:flex-row lg:items-start">
        <div className="mx-auto w-full max-w-80 shrink-0 rounded-lg border bg-background lg:sticky lg:top-0 lg:mx-0">
          {selected && (
            <MonthDays selected={selected} today={today} starts={starts} select={select} />
          )}
          {counts.isPending && <Skeleton className="m-3 h-64" />}
          <div className="flex items-center gap-1.5 border-t px-3 py-2 text-xs text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-current" />
            {t('Days with departures')}
          </div>
          <ErrorText error={counts.error} />
          {counts.isError && (
            <Button variant="ghost" size="sm" onClick={() => void counts.refetch()}>
              {t('Retry')}
            </Button>
          )}
        </div>
        {date && (
          <DepartureAgenda
            date={date}
            next={
              nextDate
                ? { day: nextDate, select: () => void setPicked(new Date(nextDate)) }
                : undefined
            }
          />
        )}
      </div>
    </Page>
  );
};
