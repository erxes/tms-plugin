import { Checkbox, RecordList } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/** Scope the header and its mixed state to the records shown in this table or group. */
export const useRowChecks = (ids: string[], label?: string) => {
  const { t } = useTranslation('tms');
  const { has, toggle, toggleAll } = RecordList.useSelection();
  const allId = useId();
  const count = ids.filter(has).length;
  const title = label ?? t('Select all rows');

  const all = (
    <Checkbox
      id={allId}
      aria-label={title}
      disabled={!ids.length}
      checked={count > 0 && count === ids.length}
      indeterminate={count > 0 && count < ids.length}
      onCheckedChange={() => toggleAll(ids)}
    />
  );

  return {
    all,
    has,
    count,
    labelled: (
      <label htmlFor={allId} className="flex items-center gap-2 text-xs text-muted-foreground">
        {all}
        {title}
        {count > 0 && <span>{t('{{total}} selected', { total: count })}</span>}
      </label>
    ),
    row: (id: string, name?: string) => (
      <Checkbox
        aria-label={name ? t('Select {{resource}}', { resource: name }) : t('Select row')}
        checked={has(id)}
        onCheckedChange={() => toggle(id)}
      />
    ),
  };
};

export const SelectRows = ({ rows }: { rows: { id: string }[] }) => {
  const checks = useRowChecks(rows.map((row) => row.id));

  return checks.labelled;
};
