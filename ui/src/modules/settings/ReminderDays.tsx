import { Input } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { NoticeRule } from './values.ts';

const MAX_DAYS = 90;

export const ReminderDays = ({
  rule,
  disabled,
  onChange,
}: {
  rule: NoticeRule;
  disabled: boolean;
  onChange: (next: NoticeRule) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);

  if (rule.days === null) return null;

  return (
    <div className="mt-1 flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground">
      <Input
        id={id}
        type="number"
        min={1}
        max={MAX_DAYS}
        value={draft ?? rule.days}
        disabled={disabled}
        className="h-7 w-16"
        onChange={(event) => {
          const days = Math.trunc(Number(event.target.value));

          setDraft(event.target.value);

          if (days >= 1 && days <= MAX_DAYS) onChange({ ...rule, days });
        }}
        onBlur={() => setDraft(null)}
      />
      <label htmlFor={id}>{t('days before')}</label>
    </div>
  );
};
