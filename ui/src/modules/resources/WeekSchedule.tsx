import { cn, RecordList } from 'erxes-ui';
import { useRowChecks } from '~/components/RowChecks.tsx';
import { useTranslation } from 'react-i18next';
import { RecordLink } from '~/components/Panel.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, label, scheduledTime } from '~/lib/format.ts';
import { DEPARTURE, RESOURCE } from '~/lib/records.ts';
import { AvailabilityBadge, useAvailabilityLabels } from './AvailabilityLabels.tsx';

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
  const { kinds } = useAvailabilityLabels();

  if ('departureId' in slot)
    return (
      <div className="rounded border bg-muted/40 px-2 py-1">
        <RecordLink contentType={DEPARTURE} contentId={slot.departureId}>
          {slot.departureCode}
        </RecordLink>
        <ScheduleTime slot={slot} date={date} />
      </div>
    );

  return (
    <div className="space-y-1 rounded border border-dashed px-2 py-1 text-sm">
      <p className="font-medium break-words">{kinds[slot.kind]}</p>
      <AvailabilityBadge status={slot.status} />
      <ScheduleTime slot={slot} date={date} />
    </div>
  );
};

const ResourceName = ({ row }: { row: Resource }) => (
  <>
    <RecordLink contentType={RESOURCE} contentId={row.id}>
      {row.name}
    </RecordLink>
    <span className="block text-xs text-muted-foreground">{label(row.type)}</span>
  </>
);

type Schedule = { week: Week; resources: Resource[]; slots: Map<string, Slot[]> };

const inDay = (slots: Slot[] | undefined, date: Day) =>
  slots
    ?.filter((slot) => slot.startsAt < date.endsAt && slot.endsAt > date.startsAt)
    .toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime()) ?? [];

const DesktopWeek = ({ week, resources, slots }: Schedule) => {
  const { t } = useTranslation('tms');
  const checks = useRowChecks(resources.map((row) => row.id));

  return (
    <section
      aria-label={t('Weekly schedule')}
      className="hidden overflow-x-auto rounded-md border md:block"
    >
      <table className="w-full min-w-224 table-fixed text-sm">
        <caption className="sr-only">
          {t('Assignments and unavailability by resource and day')}
        </caption>
        <thead className="border-b bg-muted/40 text-left">
          <tr>
            <th scope="col" className="sticky left-0 w-8 bg-background text-center">
              {checks.all}
            </th>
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
          {resources.map((row) => (
            <tr key={row.id} className={cn(checks.has(row.id) && 'bg-primary/10')}>
              <td className="sticky left-0 bg-background text-center">{checks.row(row.id)}</td>
              <th
                scope="row"
                className="bg-background p-2 text-left align-top font-medium break-words"
              >
                <ResourceName row={row} />
              </th>
              {week.days.map((date) => (
                <td key={date.date} className="space-y-1 border-l p-1 align-top">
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

const MobileWeek = ({ week, resources, slots }: Schedule) => {
  const { t } = useTranslation('tms');
  const checks = useRowChecks(resources.map((row) => row.id));

  return (
    <section aria-label={t('Weekly schedule')} className="grid gap-3 md:hidden">
      {checks.labelled}
      {resources.map((row) => {
        const list = slots.get(row.id);

        return (
          <article
            key={row.id}
            className={cn(
              'grid min-w-0 gap-2 rounded-md border p-3',
              checks.has(row.id) && 'bg-primary/10',
            )}
          >
            <header className="flex items-center gap-2 wrap-anywhere">
              {checks.row(row.id)}
              <div>
                <ResourceName row={row} />
              </div>
            </header>
            {!list?.length && (
              <p className="text-sm text-muted-foreground">
                {t('No assignments or unavailability this week')}
              </p>
            )}
            {week.days.map((date) => {
              const today = inDay(list, date);

              return (
                today.length > 0 && (
                  <div key={date.date} className="grid gap-1">
                    <h3 className="text-sm font-medium">{day(date.date)}</h3>
                    {today.map((slot) => (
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

export const WeekSchedule = ({ week, pages }: { week: Week; pages: Week[] }) => {
  const resources = pages.flatMap((page) => page.items);

  const slots = Map.groupBy(
    pages.flatMap((page) => [...page.assignments, ...page.unavailability]),
    (slot) => slot.resourceId,
  );

  return (
    <RecordList.Provider listId={week.days[0]?.date ?? 'resources'}>
      <DesktopWeek week={week} resources={resources} slots={slots} />
      <MobileWeek week={week} resources={resources} slots={slots} />
    </RecordList.Provider>
  );
};
