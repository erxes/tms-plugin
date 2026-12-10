import { IconFold, IconFoldDown, IconPlus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PlanDay } from './dayPlan.ts';

/** Completed days start folded. Open state follows the day through a move. */
export const DayGroups = ({
  days,
  add,
  busy,
  children,
}: {
  days: PlanDay[];
  add?: () => void;
  busy: boolean;
  children: (
    day: PlanDay,
    index: number,
    open: boolean,
    toggle: (open: boolean) => void,
  ) => ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const opened = (day: PlanDay) =>
    open[day.key] ?? day.entries.some((entry) => entry.key.startsWith('new-'));

  const allOpen = days.every(opened);

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap justify-between gap-2">
        {add && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={add}>
            <IconPlus aria-hidden />
            {t('Add day')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={() => setOpen(Object.fromEntries(days.map((day) => [day.key, !allOpen])))}
        >
          {allOpen ? <IconFold aria-hidden /> : <IconFoldDown aria-hidden />}
          {allOpen ? t('Collapse all days') : t('Expand all days')}
        </Button>
      </div>
      {days.map((day, index) =>
        children(day, index, opened(day), (expanded) =>
          setOpen((current) => ({ ...current, [day.key]: expanded })),
        ),
      )}
    </div>
  );
};
