import { IconCopy, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, useConfirm } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { DayPlan } from './dayPlan.ts';
import type { Language } from './languages.ts';

export const DayActions = ({
  plan,
  index,
  translate,
  busy,
}: {
  plan: DayPlan;
  index: number;
  translate: Language;
  busy: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const day = index + 1;

  const remove = async () => {
    const accepted = await confirm({
      message: t('Delete day {{day}}?', { day }),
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

  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-wrap items-center gap-1 pb-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={t('Duplicate day {{day}}', { day })}
        disabled={plan.days.length >= 365}
        onClick={(event) => {
          const form = event.currentTarget.form;

          if (form) plan.duplicate(index, new FormData(form), translate);
        }}
      >
        <IconCopy aria-hidden />
        {t('Duplicate day')}
      </Button>
      <MoveDay plan={plan} index={index} />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t('Insert day after day {{day}}', { day })}
        disabled={plan.days.length >= 365}
        onClick={() => plan.insert(index + 1)}
      >
        <IconPlus aria-hidden />
        {t('Insert day after')}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t('Delete day {{day}}', { day })}
        disabled={plan.days.length < 2}
        onClick={() => void remove()}
      >
        <IconTrash aria-hidden />
        {t('Delete day')}
      </Button>
    </fieldset>
  );
};

const MoveDay = ({ plan, index }: { plan: DayPlan; index: number }) => {
  const { t } = useTranslation('tms');
  const moveId = useId();
  const day = index + 1;

  return (
    <div className="flex min-w-0 items-center gap-1 text-xs">
      <label htmlFor={moveId}>{t('Move day')}</label>
      <select
        id={moveId}
        aria-label={t('Move day {{day}}', { day })}
        className="min-h-8 min-w-0 rounded-md border bg-background px-1 text-foreground"
        value={index}
        disabled={plan.days.length < 2}
        onChange={(event) => {
          plan.move(index, Number(event.target.value));
        }}
      >
        {plan.days.map((each, position) => (
          <option key={each.key} value={position}>
            {t('Day {{n}}', { n: position + 1 })}
          </option>
        ))}
      </select>
    </div>
  );
};
