import { Checkbox, RecordList } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/** Compact tables and their mobile cards share one selection per list. */
export const useRowChecks = (ids: string[]) => {
  const { t } = useTranslation('tms');
  const { has, toggle, toggleAll } = RecordList.useSelection();
  const allId = useId();
  const count = ids.filter(has).length;

  const all = (
    <Checkbox
      id={allId}
      aria-label={t('Select all rows')}
      checked={count > 0 && count === ids.length}
      indeterminate={count > 0 && count < ids.length}
      onCheckedChange={() => toggleAll(ids)}
    />
  );

  return {
    all,
    has,
    mobile: (
      <label htmlFor={allId} className="flex items-center gap-2 text-xs text-muted-foreground">
        {all}
        {t('Select all rows')}
        {count > 0 && <span>{t('{{total}} selected', { total: count })}</span>}
      </label>
    ),
    row: (id: string) => (
      <Checkbox aria-label={t('Select row')} checked={has(id)} onCheckedChange={() => toggle(id)} />
    ),
  };
};
