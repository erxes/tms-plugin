import { IconFold, IconFoldDown } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entry } from './entries.ts';

/**
 * The days of a version, each folded to its titles. Days with a saved plan start folded and days
 * still to fill start open, so a long tour stays short on the page.
 */
export const DayGroups = ({
  numbers,
  entries,
  children,
}: {
  numbers: number[];
  entries: Entry[];
  children: (day: number, open: boolean, toggle: (open: boolean) => void) => ReactNode;
}) => {
  const { t } = useTranslation('tms');

  const [open, setOpen] = useState(
    () => new Set(entries.filter((entry) => !entry.day).map((entry) => entry.dayNumber)),
  );

  const allOpen = numbers.every((dayNumber) => open.has(dayNumber));

  const toggle = (dayNumber: number, opened: boolean) => {
    const next = new Set(open);

    if (opened) next.add(dayNumber);
    else next.delete(dayNumber);

    setOpen(next);
  };

  return (
    <div className="flex flex-col">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-end"
        onClick={() => setOpen(new Set(allOpen ? [] : numbers))}
      >
        {allOpen ? <IconFold aria-hidden /> : <IconFoldDown aria-hidden />}
        {allOpen ? t('Collapse all days') : t('Expand all days')}
      </Button>
      {numbers.map((day) => children(day, open.has(day), (opened) => toggle(day, opened)))}
    </div>
  );
};
