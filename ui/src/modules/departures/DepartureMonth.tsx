import type { ReactNode, Ref } from 'react';
import { cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useRowChecks } from '~/components/RowChecks.tsx';
import type { DepartureListed } from '~/lib/api.ts';
import { DepartureCard } from './DepartureCard.tsx';

/** Each cell stacks starts, including simultaneous departures. Times are local to the operator. */
const schedule = (rows: DepartureListed[]) => {
  const byHour = new Map<number | null, string[]>();
  const slots = new Map<string, DepartureListed[]>();
  let first = 8;
  let last = 17;
  let untimed = false;

  for (const row of rows.toSorted((a, b) =>
    (a.departureTime ?? '').localeCompare(b.departureTime ?? ''),
  )) {
    const hour = row.departureTime ? Number(row.departureTime.slice(0, 2)) : null;

    if (hour === null) untimed = true;
    else {
      first = Math.min(first, hour);
      last = Math.max(last, hour);
    }

    const ids = byHour.get(hour) ?? [];
    ids.push(row.id);
    byHour.set(hour, ids);
    const key = `${row.startDate}/${hour}`;
    const entries = slots.get(key) ?? [];
    entries.push(row);
    slots.set(key, entries);
  }

  const hours = Array.from({ length: last - first + 1 }, (_, index) => first + index);

  return { slots, byHour, hours: untimed ? [null, ...hours] : hours };
};

interface Month {
  days: string[];
  today: string;
  date: string;
  select: (value: string) => void;
}

const Hour = ({ hour, ids }: { hour: number | null; ids: string[] }) => {
  const { t } = useTranslation('tms');
  const time = hour === null ? t('Time TBD') : `${String(hour).padStart(2, '0')}:00`;
  const checks = useRowChecks(ids, t('Select departures at {{time}}', { time }));

  return (
    <th
      scope="row"
      className="sticky left-0 z-1 border-b bg-background px-2 text-xs font-medium text-muted-foreground tabular-nums group-last:border-b-0"
    >
      <div className="flex items-center gap-1.5">
        <span className="flex w-4 shrink-0">{checks.all}</span>
        {time}
      </div>
    </th>
  );
};

const MonthHeader = ({ days, today, date, select, children }: Month & { children: ReactNode }) => {
  const format = useFormat();

  return (
    <thead className="sticky top-0 z-10 bg-background">
      <tr>
        <th scope="col" className="sticky left-0 z-10 w-24 min-w-24 border-b bg-background">
          <div className="flex items-center gap-1.5 px-2 text-xs font-medium">{children}</div>
        </th>
        {days.map((value) => (
          <th
            scope="col"
            key={value}
            data-date={value}
            className={cn(
              'w-44 min-w-44 border-b border-l py-1 text-center font-medium',
              value < today && 'bg-muted/60',
            )}
          >
            <button
              type="button"
              aria-pressed={value === date}
              aria-current={value === today ? 'date' : undefined}
              title={format.date(value, 'PPPP')}
              onClick={() => select(value)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-muted-foreground hover:bg-muted',
                value >= today && 'text-foreground',
                value === date && 'text-primary-text',
              )}
            >
              {format.date(value, 'EEE')}
              <span
                className={cn(
                  'grid size-6 place-items-center rounded-full font-semibold',
                  value === date && 'bg-primary/10',
                  value === today && 'bg-primary text-primary-foreground',
                )}
              >
                {format.date(value, 'd')}
              </span>
            </button>
          </th>
        ))}
      </tr>
    </thead>
  );
};

// A multi-day tour remains current until its scheduled return, or through its final day.
const isPast = (row: DepartureListed, today: string, localTime: string) =>
  row.endDate < today ||
  (row.endDate === today && row.returnTime !== null && row.returnTime <= localTime);

export const DepartureMonth = ({
  rows,
  viewport,
  localTime,
  days,
  today,
  date,
  select,
}: Month & { rows: DepartureListed[]; localTime: string; viewport: Ref<HTMLElement> }) => {
  const { t } = useTranslation('tms');
  const { slots, byHour, hours } = schedule(rows);
  const checks = useRowChecks(rows.map((row) => row.id));

  return (
    <section
      ref={viewport}
      aria-label={t('Monthly schedule')}
      className="board-scroll min-h-0 flex-1 scroll-pt-12 scroll-pl-24 overflow-auto overscroll-contain rounded-lg border"
    >
      <table className="h-full w-max table-fixed border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{t('Monthly schedule')}</caption>
        <MonthHeader days={days} today={today} date={date} select={select}>
          <span className="flex w-4 shrink-0">{checks.all}</span>
          <span aria-live="polite">
            {checks.count ? `${checks.count}/${rows.length}` : t('Time')}
          </span>
        </MonthHeader>
        <tbody>
          {hours.map((hour) => (
            <tr key={hour ?? 'untimed'} className="group">
              <Hour hour={hour} ids={byHour.get(hour) ?? []} />
              {days.map((value) => {
                const entries = slots.get(`${value}/${hour}`);

                return (
                  <td
                    key={value}
                    className={cn(
                      'h-14 w-44 min-w-44 max-w-44 border-b border-l p-1 align-top group-last:border-b-0',
                      !entries &&
                        'tms-calendar-free cursor-grab select-none active:cursor-grabbing',
                      value < today && 'bg-muted/50',
                      value === date && 'bg-primary/5',
                    )}
                  >
                    {entries && (
                      <div className="flex flex-col gap-1">
                        {entries.map((row) => (
                          <DepartureCard
                            key={row.id}
                            row={row}
                            past={isPast(row, today, localTime)}
                            selected={checks.has(row.id)}
                          >
                            {checks.row(row.id, row.code)}
                          </DepartureCard>
                        ))}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
};
