import {
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleDashed,
  IconMapPin,
  IconPhoto,
  IconPlus,
} from '@tabler/icons-react';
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

const DayStatus = ({ day, template }: { day: RailDay; template?: boolean }) => {
  const { t } = useTranslation('tms');

  return day.invalid ? (
    <IconAlertTriangle
      aria-label={t('Needs fixing')}
      className="size-4 flex-none text-destructive"
    />
  ) : day.complete ? (
    <IconCircleCheck aria-label={t('Written')} className="size-4 flex-none text-success" />
  ) : template ? (
    <IconMapPin aria-hidden className="size-4 flex-none" />
  ) : (
    <IconCircleDashed aria-hidden className="size-4 flex-none text-muted-foreground" />
  );
};

const ROW =
  'flex w-full min-w-0 shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent';

const Row = ({
  shown,
  onPick,
  icon,
  label,
  detail,
}: {
  shown: boolean;
  onPick: () => void;
  icon: ReactNode;
  label: string;
  detail?: string;
}) => (
  <button
    type="button"
    aria-current={shown ? 'true' : undefined}
    onClick={onPick}
    className={cn(ROW, shown && 'bg-primary/10 text-primary-text hover:bg-primary/10')}
  >
    {icon}
    <span className="flex min-w-0 flex-col gap-1">
      <span className="font-medium @3xl:whitespace-nowrap">{label}</span>
      {detail && (
        <span className="hidden truncate text-xs text-muted-foreground @3xl:block">{detail}</span>
      )}
    </span>
  </button>
);

const DayCount = ({ days, template }: { days: RailDay[]; template?: boolean }) => {
  const { t } = useTranslation('tms');
  const written = days.filter((day) => day.complete && !day.invalid).length;

  if (template)
    return (
      <div className="col-span-full flex flex-col gap-2 px-2 py-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t('Day-by-day itinerary')}</h3>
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

  return (
    <p className="text-xs text-muted-foreground">
      {t('{{written}} of {{count}} days written', { written, count: days.length })}
    </p>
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
  template,
  shown,
  onPick,
  add,
  busy,
  settings,
}: {
  days: RailDay[];
  template?: boolean;
  shown: string;
  onPick: (key: string) => void;
  add?: () => void;
  busy: boolean;
  /** The key of the cover and notes row. */
  settings: string;
}) => {
  const { t } = useTranslation('tms');

  return (
    <nav
      aria-label={t('Days')}
      className={cn(
        'flex min-w-0 flex-col gap-2 @3xl:sticky @3xl:w-60 @3xl:flex-none',
        template
          ? 'grid grid-cols-2 p-3 @3xl:flex @3xl:top-20 @3xl:w-64 @3xl:gap-3 @3xl:p-4'
          : '@3xl:top-2',
      )}
    >
      <DayCount template={template} days={days} />
      <ol className="col-span-full flex min-w-0 gap-1 overflow-x-auto @3xl:max-h-80 @3xl:flex-col @3xl:overflow-y-auto">
        {days.map((day, index) => (
          <li
            ref={day.key === shown ? revealDay : undefined}
            key={day.key}
            className="min-w-0 shrink-0"
          >
            <Row
              shown={day.key === shown}
              onPick={() => onPick(day.key)}
              label={t('Day {{n}}', { n: index + 1 })}
              detail={day.title || (template ? t('Add a title') : t('Not written yet'))}
              icon={<DayStatus day={day} template={template} />}
            />
          </li>
        ))}
      </ol>
      {add && (
        <Button
          type="button"
          variant="outline"
          size={template ? 'default' : 'sm'}
          className={template ? 'w-full' : 'self-start'}
          disabled={busy}
          onClick={add}
        >
          <IconPlus aria-hidden />
          {t('Add day')}
        </Button>
      )}
      <div className={template ? '@3xl:border-t @3xl:pt-2' : 'border-t pt-2'}>
        <Row
          shown={shown === settings}
          onPick={() => onPick(settings)}
          label={t('Cover and notes')}
          icon={<IconPhoto aria-hidden className="size-4 flex-none text-muted-foreground" />}
        />
      </div>
    </nav>
  );
};
