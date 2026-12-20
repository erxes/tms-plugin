import {
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleDashed,
  IconPhoto,
  IconPlus,
} from '@tabler/icons-react';
import { Button, cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface RailDay {
  key: string;
  /** The titles of its entries, as typed so far. */
  title: string;
  /** The last save found a problem in it. */
  invalid: boolean;
}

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
    <span className="flex min-w-0 flex-col">
      <span className="font-medium whitespace-nowrap">{label}</span>
      {detail && (
        <span className="hidden truncate text-xs text-muted-foreground @3xl:block">{detail}</span>
      )}
    </span>
  </button>
);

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
  settings,
}: {
  days: RailDay[];
  shown: string;
  onPick: (key: string) => void;
  add?: () => void;
  busy: boolean;
  /** The key of the cover and notes row. */
  settings: string;
}) => {
  const { t } = useTranslation('tms');
  const written = days.filter((day) => day.title).length;

  return (
    <nav
      aria-label={t('Days')}
      className="flex min-w-0 flex-col gap-2 @3xl:sticky @3xl:top-2 @3xl:w-60 @3xl:flex-none"
    >
      <p className="text-xs text-muted-foreground">
        {t('{{written}} of {{count}} days written', { written, count: days.length })}
      </p>
      <ol className="flex min-w-0 gap-1 overflow-x-auto @3xl:flex-col @3xl:overflow-visible">
        {days.map((day, index) => (
          <li key={day.key} className="min-w-0 shrink-0 @3xl:shrink">
            <Row
              shown={day.key === shown}
              onPick={() => onPick(day.key)}
              label={t('Day {{n}}', { n: index + 1 })}
              detail={day.title || t('Not written yet')}
              icon={
                day.invalid ? (
                  <IconAlertTriangle
                    aria-label={t('Needs fixing')}
                    className="size-4 flex-none text-destructive"
                  />
                ) : day.title ? (
                  <IconCircleCheck
                    aria-label={t('Written')}
                    className="size-4 flex-none text-success"
                  />
                ) : (
                  <IconCircleDashed
                    aria-hidden
                    className="size-4 flex-none text-muted-foreground"
                  />
                )
              }
            />
          </li>
        ))}
      </ol>
      {add && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={busy}
          onClick={add}
        >
          <IconPlus aria-hidden />
          {t('Add day')}
        </Button>
      )}
      <div className="border-t pt-2">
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
