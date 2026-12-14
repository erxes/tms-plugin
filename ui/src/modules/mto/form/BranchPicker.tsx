import { Checkbox, Label } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { TILE } from './Choices.tsx';
import { MAX_BRANCHES } from './model.ts';

export const BranchPicker = ({
  branches,
  value,
  onChange,
}: {
  branches: { id: string; name: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const full = value.length >= MAX_BRANCHES;

  return (
    <fieldset className="flex flex-col gap-3" aria-describedby={`${id}-hint`}>
      <legend className="mb-3 text-sm font-medium">{t('Branch associations')}</legend>
      <div className="flex items-center justify-between gap-3 rounded-lg bg-primary/5 px-4 py-3 text-sm">
        <span id={`${id}-hint`} className="text-muted-foreground">
          {t('Choose up to {{count}} branch associations', { count: MAX_BRANCHES })}
        </span>
        <span className="font-bold text-primary">
          {value.length} / {MAX_BRANCHES}
        </span>
      </div>
      {branches.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('MTO has no branch associations for this membership type')}
        </p>
      )}
      <div className="grid gap-2 @lg:grid-cols-2">
        {branches.map((branch) => {
          const checked = value.includes(branch.id);

          return (
            <div key={branch.id} className={TILE}>
              <Checkbox
                id={`${id}-${branch.id}`}
                checked={checked}
                disabled={!checked && full}
                onCheckedChange={(next) =>
                  onChange(
                    next ? [...value, branch.id] : value.filter((item) => item !== branch.id),
                  )
                }
                className="mt-0.5 shrink-0"
              />
              <Label
                htmlFor={`${id}-${branch.id}`}
                variant="plain"
                className="flex-1 wrap-break-word"
              >
                {branch.name}
              </Label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
};
