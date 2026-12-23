import type { Icon } from '@tabler/icons-react';
import { Combobox, EntityPicker, PanelFormRow, Popover } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PICKED, useError } from './Forms.tsx';

/** A record as a picker shows it. */
export interface Picked {
  id: string;
  name: string;
}

/** What the member typed into a picker, which the server searches once the list is open. */
export const usePickerSearch = () => {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');

  return { open, setOpen, setTyped, search: typed.trim() || undefined };
};

type Search = ReturnType<typeof usePickerSearch>;

/** What every record picker takes; each one brings its own list. */
export interface PickerProps {
  name: string;
  label?: string;
  hint?: string;
  required?: boolean;
  defaultValue?: Picked | null;
  onChange?: (picked: Picked | null) => void;
  /** A first row that picks no record; the form then sends `value`. */
  none?: { value: string; label: string };
}

/**
 * A form field that picks one record from a list the server searches as the member types, so
 * every record can be found however many there are.
 */
export const PickerField = <T extends { id: string }>({
  label,
  icon,
  hint,
  name,
  required,
  defaultValue = null,
  onChange,
  none,
  search,
  rows,
  nameOf,
  loading,
  error,
}: PickerProps & {
  label: string;
  icon: Icon;
  search: Search;
  rows: T[];
  nameOf: (row: T) => string;
  loading: boolean;
  error: Error | null;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const [choice, setPicked] = useState<Picked | null>();
  const picked = choice === undefined ? defaultValue : choice;

  const pick = (next: Picked | null) => {
    setPicked(next);
    onChange?.(next);
    search.setOpen(false);
  };

  return (
    <PanelFormRow
      label={label}
      icon={icon}
      hint={hint}
      htmlFor={id}
      required={required}
      error={useError(name)}
    >
      <input
        type="hidden"
        name={name}
        value={picked?.id ?? none?.value ?? ''}
        {...{ [PICKED]: required ? '' : undefined }}
      />
      <Popover open={search.open} onOpenChange={search.setOpen}>
        <Combobox.Trigger id={id} variant="bordered" className="w-full">
          <Combobox.Value value={picked?.name ?? none?.label} placeholder={t('Pick one')} />
        </Combobox.Trigger>
        <Combobox.Content>
          <EntityPicker
            items={rows}
            itemKey={(row) => ({ id: row.id, label: nameOf(row) })}
            value={picked ? [picked.id] : []}
            onValueChange={([next]) => {
              const row = rows.find((item) => item.id === next);

              pick(row ? { id: row.id, name: nameOf(row) } : null);
            }}
            loading={loading}
            error={error}
            onSearchChange={search.setTyped}
            searchPlaceholder={t('Search')}
            noneLabel={none?.label}
          />
        </Combobox.Content>
      </Popover>
    </PanelFormRow>
  );
};
