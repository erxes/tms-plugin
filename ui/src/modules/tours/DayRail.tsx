import { IconAlertTriangle, IconCheck, IconPhoto, IconPlus } from '@tabler/icons-react';
import { Button, cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ShareBar } from '~/components/ShareBar.tsx';

export interface RailDay {
  key: string;
  /** The titles of its entries, as typed so far. */
  title: string;
  /** The last save found a problem in it. */
  invalid: boolean;
  complete: boolean;
}

const BADGE =
  'flex size-6 flex-none items-center justify-center rounded-full text-xs font-semibold';

/** The day's number, until it is written or the last save found a problem in it. */
const DayBadge = ({ day, number }: { day: RailDay; number: number }) => {
  const { t } = useTranslation('tms');

  if (day.invalid)
    return (
      <span className={cn(BADGE, 'bg-destructive/10 text-destructive')}>
        <IconAlertTriangle aria-label={t('Needs fixing')} className="size-4" />
      </span>
    );

  if (day.complete)
    return (
      <span className={cn(BADGE, 'bg-success/10 text-success')}>
        <IconCheck aria-label={t('Written')} className="size-4" />
      </span>
    );

  return (
    <span aria-hidden className={cn(BADGE, 'border bg-background tabular-nums')}>
      {number}
    </span>
  );
};

/** One row to pick; `shown` marks the one on the page. */
const Row = ({
  shown,
  onPick,
  children,
}: {
  shown: boolean;
  onPick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-current={shown ? 'true' : undefined}
    onClick={onPick}
    className={cn(
      'flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
      shown && 'bg-primary/10 text-primary-text hover:bg-primary/10',
    )}
  >
    {children}
  </button>
);

/** A day by its number and its title: the title leads, since it is what tells days apart. */
const DayRow = ({
  day,
  number,
  ...row
}: {
  day: RailDay;
  number: number;
  shown: boolean;
  onPick: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <Row {...row}>
      <DayBadge day={day} number={number} />
      <span className="flex min-w-0 flex-col">
        <span className="font-medium whitespace-nowrap @3xl:text-xs @3xl:font-normal @3xl:text-muted-foreground">
          {t('Day {{n}}', { n: number })}
        </span>
        <span
          className={cn(
            'hidden truncate @3xl:block',
            day.title ? 'font-medium' : 'text-muted-foreground',
          )}
        >
          {day.title || t('Add a title')}
        </span>
      </span>
    </Row>
  );
};

const DayCount = ({ days }: { days: RailDay[] }) => {
  const { t } = useTranslation('tms');
  const written = days.filter((day) => day.complete && !day.invalid).length;

  return (
    <div className="flex w-full flex-col gap-2 px-2 py-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t('Days')}</h3>
        <span aria-hidden className="text-xs text-muted-foreground tabular-nums">
          {written} / {days.length}
        </span>
      </div>
      <progress
        className="sr-only"
        aria-label={t('{{written}} of {{count}} days written', { written, count: days.length })}
        value={written}
        max={days.length}
      />
      <ShareBar
        className="h-1"
        total={days.length}
        parts={[{ key: 'written', value: written, fill: 'bg-primary' }]}
      />
    </div>
  );
};

const revealDay = (item: HTMLLIElement | null) => {
  const rail = item?.parentElement;

  if (!rail || !item) return;
  const frame = rail.getBoundingClientRect();
  const bounds = item.getBoundingClientRect();

  if (
    bounds.left < frame.left ||
    bounds.right > frame.right ||
    bounds.top < frame.top ||
    bounds.bottom > frame.bottom
  ) {
    item.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
};

/**
 * The itinerary's days to pick from, one shown at a time: each says whether it is written, and
 * the last row holds the version's cover and notes. A column beside the day when there is room,
 * a row above it otherwise.
 */
export const DayRail = ({
  days,
  shown,
  onPick,
  add,
  busy,
  stickyHeader,
  settings,
}: {
  days: RailDay[];
  shown: string;
  onPick: (key: string) => void;
  add?: () => void;
  busy: boolean;
  stickyHeader?: boolean;
  /** The key of the cover and notes row. */
  settings: string;
}) => {
  const { t } = useTranslation('tms');

  return (
    <nav
      aria-label={t('Days')}
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-2 p-3 @3xl:sticky @3xl:w-64 @3xl:flex-none @3xl:flex-col @3xl:flex-nowrap @3xl:items-stretch @3xl:gap-3 @3xl:p-4',
        stickyHeader ? '@3xl:top-20' : '@3xl:top-0',
      )}
    >
      <DayCount days={days} />
      <ol className="flex w-full min-w-0 gap-1 overflow-x-auto @3xl:max-h-96 @3xl:flex-col @3xl:overflow-y-auto">
        {days.map((day, index) => (
          <li
            ref={day.key === shown ? revealDay : undefined}
            key={day.key}
            className="min-w-0 shrink-0"
          >
            <DayRow
              day={day}
              number={index + 1}
              shown={day.key === shown}
              onPick={() => onPick(day.key)}
            />
          </li>
        ))}
      </ol>
      {add && (
        <Button
          type="button"
          variant="outline"
          className="@3xl:w-full"
          disabled={busy}
          onClick={add}
        >
          <IconPlus aria-hidden />
          {t('Add day')}
        </Button>
      )}
      <div className="min-w-0 flex-1 @3xl:flex-none @3xl:border-t @3xl:pt-2">
        <Row shown={shown === settings} onPick={() => onPick(settings)}>
          <span className={BADGE}>
            <IconPhoto aria-hidden className="size-4" />
          </span>
          <span className="min-w-0 font-medium">{t('Cover and notes')}</span>
        </Row>
      </div>
    </nav>
  );
};
