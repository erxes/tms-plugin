import {
  type Icon,
  IconBox,
  IconBus,
  IconSteeringWheel,
  IconTool,
  IconUser,
  IconUsersGroup,
} from '@tabler/icons-react';
import { cn, useFormat, useMediaQuery } from 'erxes-ui';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordLink } from '~/components/Panel.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, label, scheduledTime } from '~/lib/format.ts';
import { DEPARTURE, RESOURCE } from '~/lib/records.ts';
import { useAvailabilityLabels } from './AvailabilityLabels.tsx';

export type Week = Outputs['assignments']['week'];

type Slot = Week['assignments'][number] | Week['unavailability'][number];

type Day = Week['days'][number];

type Resource = Week['items'][number];

const ScheduleTime = ({ slot, date }: { slot: Slot; date: Day }) => (
  <div
    className="text-xs text-muted-foreground tabular-nums"
    title={`${scheduledTime(slot.startsLocal)} – ${scheduledTime(slot.endsLocal)}`}
  >
    {slot.startsAt < date.startsAt ? '00:00' : slot.startsLocal.slice(11, 16)} –{' '}
    {slot.endsAt >= date.endsAt ? '24:00' : slot.endsLocal.slice(11, 16)}
  </div>
);

const ScheduleCard = ({ slot, date }: { slot: Slot; date: Day }) => {
  const { kinds, statuses } = useAvailabilityLabels();

  if ('departureId' in slot)
    return (
      <div className="rounded-md border-l-3 border-info bg-info/10 px-2 py-1.5 text-xs text-info-text wrap-anywhere">
        <RecordLink contentType={DEPARTURE} contentId={slot.departureId}>
          {slot.departureCode}
        </RecordLink>
        <ScheduleTime slot={slot} date={date} />
      </div>
    );

  return (
    <div className="space-y-1 rounded-md border-l-3 border-warning bg-warning/5 px-2 py-1.5 text-xs">
      <p className="font-medium wrap-anywhere">{kinds[slot.kind]}</p>
      <p className="text-warning-text wrap-anywhere">{statuses[slot.status]}</p>
      <ScheduleTime slot={slot} date={date} />
    </div>
  );
};

const TYPE_ICONS = {
  guide: IconUser,
  driver: IconSteeringWheel,
  vehicle: IconBus,
  equipment: IconTool,
  staff: IconUsersGroup,
  other: IconBox,
} satisfies Record<Resource['type'], Icon>;

const ResourceName = ({ row }: { row: Resource }) => {
  const TypeIcon = TYPE_ICONS[row.type];

  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
        <TypeIcon className="size-4" />
      </span>
      <div className="min-w-0 text-sm wrap-anywhere">
        <RecordLink contentType={RESOURCE} contentId={row.id}>
          {row.name}
        </RecordLink>
        <span className="block text-xs font-normal text-muted-foreground">{label(row.type)}</span>
      </div>
    </div>
  );
};

type Schedule = {
  week: Week;
  resources: Resource[];
  slots: Map<string, Slot[]>;
  today: string | undefined;
};

type Viewport = { viewport: Ref<HTMLElement> };

const inDay = (slots: Slot[] | undefined, date: Day) =>
  slots
    ?.filter((slot) => slot.startsAt < date.endsAt && slot.endsAt > date.startsAt)
    .toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime()) ?? [];

const DesktopWeek = ({ week, resources, slots, today, viewport }: Schedule & Viewport) => {
  const { t } = useTranslation('tms');
  const format = useFormat();

  return (
    <section
      ref={viewport}
      aria-label={t('Weekly schedule')}
      className="board-scroll min-h-0 overflow-auto rounded-lg border"
    >
      <table className="w-full min-w-252 table-fixed border-separate border-spacing-0 text-sm">
        <caption className="sr-only">
          {t('Assignments and unavailability by resource and day')}
        </caption>
        <thead className="sticky top-0 z-10 bg-background">
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-10 w-56 border-b bg-background px-3 text-left text-xs font-medium text-muted-foreground"
            >
              {t('Resource')}
            </th>
            {week.days.map((date) => (
              <th
                scope="col"
                key={date.date}
                data-date={date.date}
                aria-current={date.date === today ? 'date' : undefined}
                title={format.date(date.date, 'PPPP')}
                className={cn(
                  'border-b border-l py-2 text-center text-xs font-medium text-muted-foreground',
                  date.date === today && 'bg-primary/5 text-primary-text',
                )}
              >
                <time dateTime={date.date} className="inline-flex items-center gap-1">
                  {format.date(date.date, 'EEE')}
                  <span
                    className={cn(
                      'grid size-6 place-items-center rounded-full font-semibold',
                      date.date === today && 'bg-primary text-primary-foreground',
                    )}
                  >
                    {format.date(date.date, 'd')}
                  </span>
                </time>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {resources.map((row) => (
            <tr key={row.id} className="group hover:bg-muted/40">
              <th
                scope="row"
                className="sticky left-0 z-1 border-b bg-background px-3 py-2 text-left group-last:border-b-0"
              >
                <ResourceName row={row} />
              </th>
              {week.days.map((date, index) => (
                <td
                  key={date.date}
                  className={cn(
                    'space-y-1 border-b border-l p-1 align-top group-last:border-b-0',
                    date.date === today && 'bg-primary/5',
                    index >= 5 && date.date !== today && 'bg-muted/40',
                  )}
                >
                  {inDay(slots.get(row.id), date).map((slot) => (
                    <ScheduleCard key={slot.id} slot={slot} date={date} />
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

const MobileWeek = ({ week, resources, slots, today }: Schedule) => {
  const { t } = useTranslation('tms');

  return (
    <section aria-label={t('Weekly schedule')} className="grid gap-2 pb-3">
      {resources.map((row) => {
        const list = slots.get(row.id);

        return (
          <article key={row.id} className="grid min-w-0 gap-2 rounded-lg border p-3">
            <header className="flex items-center justify-between gap-2">
              <ResourceName row={row} />
              {!list?.length && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t('Nothing scheduled')}
                </span>
              )}
            </header>
            {week.days.map((date) => {
              const entries = inDay(list, date);

              return (
                entries.length > 0 && (
                  <div key={date.date} className="grid gap-1">
                    <h3
                      aria-current={date.date === today ? 'date' : undefined}
                      className={cn(
                        'text-xs font-medium',
                        date.date === today && 'text-primary-text',
                      )}
                    >
                      {day(date.date)}
                    </h3>
                    {entries.map((slot) => (
                      <ScheduleCard key={slot.id} slot={slot} date={date} />
                    ))}
                  </div>
                )
              );
            })}
          </article>
        );
      })}
    </section>
  );
};

export const WeekSchedule = ({
  week,
  pages,
  today,
  viewport,
}: Pick<Schedule, 'week' | 'today'> & Viewport & { pages: Week[] }) => {
  const { t } = useTranslation('tms');
  const mobile = useMediaQuery('(max-width: 767px)');
  const resources = pages.flatMap((page) => page.items);

  const slots = Map.groupBy(
    pages.flatMap((page) => [...page.assignments, ...page.unavailability]),
    (slot) => slot.resourceId,
  );

  const schedule = { week, resources, slots, today };

  if (mobile) return <MobileWeek {...schedule} />;

  return (
    <>
      <DesktopWeek {...schedule} viewport={viewport} />
      {!slots.size && !pages.at(-1)?.nextCursor && (
        <p className="text-center text-xs text-muted-foreground">
          {t('No assignments or unavailability this week')}
        </p>
      )}
    </>
  );
};
