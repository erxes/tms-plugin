import {
  IconArrowDown,
  IconArrowUp,
  IconCopy,
  IconDots,
  IconRowInsertBottom,
  IconTrash,
} from '@tabler/icons-react';
import { Button, DropdownMenu, useConfirm } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { DayPlan } from './dayPlan.ts';

/** Asks before taking the day off the draft. */
const useRemoveDay = (plan: DayPlan, index: number) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();

  return async () => {
    const accepted = await confirm({
      message: t('Delete day {{day}}?', { day: index + 1 }),
      options: {
        description: t('Its entries and photos will be removed from this draft when you save.'),
        okLabel: t('Delete day'),
        variants: { ok: 'destructive' },
      },
    }).then(
      () => true,
      () => false,
    );

    if (accepted) plan.remove(index);
  };
};

/** The shown day's changes behind one "…" on its header: copy, add after, move, delete. */
export const DayActions = ({
  plan,
  index,
  busy,
  onAdded,
}: {
  plan: DayPlan;
  index: number;
  busy: boolean;
  /** Hears the key of a day this menu made, to show it. */
  onAdded: (key: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const anchor = useRef<HTMLSpanElement>(null);
  const day = index + 1;
  const full = plan.days.length >= 365;
  const last = plan.days.length - 1;

  const remove = useRemoveDay(plan, index);

  // The menu opens in a portal: the day's form is found from where the button sits.
  const duplicate = () => {
    const form = anchor.current?.closest('form');

    const key = form && plan.duplicate(index, new FormData(form));

    if (key) onAdded(key);
  };

  return (
    <span ref={anchor}>
      <DropdownMenu>
        <DropdownMenu.Trigger
          disabled={busy}
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('Day {{day}} actions', { day })}
            />
          }
        >
          <IconDots />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.Item disabled={full} onClick={duplicate}>
            <IconCopy />
            {t('Duplicate day')}
          </DropdownMenu.Item>
          <DropdownMenu.Item disabled={full} onClick={() => onAdded(plan.insert(index + 1))}>
            <IconRowInsertBottom />
            {t('Insert day after')}
          </DropdownMenu.Item>
          <DropdownMenu.Item disabled={index === 0} onClick={() => plan.move(index, index - 1)}>
            <IconArrowUp />
            {t('Move up')}
          </DropdownMenu.Item>
          <DropdownMenu.Item disabled={index === last} onClick={() => plan.move(index, index + 1)}>
            <IconArrowDown />
            {t('Move down')}
          </DropdownMenu.Item>
          <DropdownMenu.Item
            variant="destructive"
            disabled={plan.days.length < 2}
            onClick={() => void remove()}
          >
            <IconTrash />
            {t('Delete day')}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
    </span>
  );
};
