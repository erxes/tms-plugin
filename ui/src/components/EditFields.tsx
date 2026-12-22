import { useAccess } from '~/lib/access.tsx';
import { memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconCoins, IconUserCircle } from '@tabler/icons-react';
import {
  Button,
  Combobox,
  Command,
  DatePicker,
  NumberField,
  PanelField,
  PanelFieldTrigger,
  PopoverScoped,
  RecordTableInlineCell,
  SelectMember,
  StringArrayInput,
  TextField,
  toIsoDay,
  fromAmountInput,
  toAmountInput,
} from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { items } from '~/lib/form.ts';
import { ListField } from './ListField.tsx';
import { CURRENCY_CODES, day, label as labelOf, money } from '~/lib/format.ts';

interface Row<T> {
  label: string;
  icon: Icon;
  scope: string;
  value: T;
  onSave: (next: T) => void;
}

export const Editable = ({ editable, children }: { editable: boolean; children: ReactNode }) => {
  const { readOnly } = useAccess();

  return (
    <fieldset
      disabled={!editable || readOnly}
      className="contents [&_button:disabled]:cursor-default [&_button:disabled]:opacity-100"
    >
      {children}
    </fieldset>
  );
};

const useEmpty = () => useTranslation('tms').t('Empty');

export const EditText = ({ label, icon, scope, value, onSave }: Row<string>) => {
  const { t } = useTranslation('tms');
  const empty = useEmpty();

  return (
    <PanelField label={t(label)} icon={icon}>
      <TextField
        scope={scope}
        value={value}
        placeholder={empty}
        variant="field"
        onSave={(next) => {
          if (next.trim() !== value) onSave(next.trim());
        }}
      />
    </PanelField>
  );
};

/** Short words as core's tags, each added or taken off saved at once. */
export const EditTags = ({ label, icon, value, onSave }: Omit<Row<string[]>, 'scope'>) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <PanelField label={t(label)} icon={icon} htmlFor={id} cell={false}>
      <StringArrayInput id={id} value={value} placeholder={t('Add')} onValueChange={onSave} />
    </PanelField>
  );
};

/** Sentences, one to a box, saved together; the row shows them numbered. */
export const EditItems = ({ label, icon, scope, value, onSave }: Row<string[]>) => {
  const { t } = useTranslation('tms');
  const empty = useEmpty();
  const [open, setOpen] = useState(false);

  return (
    <PanelField label={t(label)} icon={icon} placeholder={value.length ? undefined : empty}>
      <PopoverScoped scope={scope} open={open} onOpenChange={setOpen}>
        <PanelFieldTrigger>
          {value.map((item, index) => `${index + 1}. ${item}`).join('  ')}
        </PanelFieldTrigger>
        <RecordTableInlineCell.Content className="w-lg">
          <form
            className="flex flex-col gap-2 p-2"
            onSubmit={(event) => {
              event.preventDefault();
              const next = items(new FormData(event.currentTarget), 'items');

              if (next.join('\n') !== value.join('\n')) onSave(next);
              setOpen(false);
            }}
          >
            <ListField label={t(label)} icon={icon} name="items" defaultValue={value} />
            <Button type="submit" size="sm" className="self-end">
              {t('Save')}
            </Button>
          </form>
        </RecordTableInlineCell.Content>
      </PopoverScoped>
    </PanelField>
  );
};

export const EditNumber = ({
  label,
  icon,
  scope,
  value,
  onSave,
  format,
}: Omit<Row<number | null>, 'onSave'> & {
  onSave: (next: number) => void;
  format?: (value: number) => string;
}) => {
  const { t } = useTranslation('tms');
  const empty = useEmpty();

  return (
    <PanelField label={t(label)} icon={icon} placeholder={value === null ? empty : undefined}>
      <NumberField
        scope={scope}
        value={value ?? 0}
        variant="field"
        formatValue={(next) => (value === null ? '' : (format?.(next) ?? String(next)))}
        onSave={(saved) => {
          if (saved !== value) onSave(saved);
        }}
      />
    </PanelField>
  );
};

export const EditDay = ({ label, icon, scope, value, onSave }: Row<string | null>) => {
  const { t } = useTranslation('tms');
  const empty = useEmpty();
  const [open, setOpen] = useState(false);

  return (
    <PanelField label={t(label)} icon={icon} placeholder={value ? undefined : empty}>
      <PopoverScoped scope={scope} open={open} onOpenChange={setOpen}>
        <PanelFieldTrigger>{value ? day(value) : ''}</PanelFieldTrigger>
        <RecordTableInlineCell.Content className="w-auto">
          <DatePicker
            clearLabel={t('Clear')}
            value={value ? new Date(`${value}T00:00:00`) : undefined}
            defaultMonth={value ? new Date(`${value}T00:00:00`) : undefined}
            onChange={(date) => {
              const next = date instanceof Date ? toIsoDay(date) : null;

              if (next !== value) onSave(next);
              setOpen(false);
            }}
          />
        </RecordTableInlineCell.Content>
      </PopoverScoped>
    </PanelField>
  );
};

/**
 * One of `options`, each shown by its name in `names` or else as a code's label; a `value` of
 * null shows as empty until one is picked.
 */
export const EditChoice = <T extends string>({
  label,
  icon,
  scope,
  value,
  onSave,
  options,
  names = {},
}: Omit<Row<T>, 'value'> & {
  value: T | null;
  options: readonly T[];
  names?: Partial<Record<T, string>>;
}) => {
  const { t } = useTranslation('tms');
  const empty = useEmpty();
  const [open, setOpen] = useState(false);
  const nameOf = (option: T) => names[option] ?? labelOf(option);

  return (
    <PanelField label={t(label)} icon={icon}>
      <PopoverScoped scope={scope} open={open} onOpenChange={setOpen}>
        <PanelFieldTrigger>{value === null ? empty : nameOf(value)}</PanelFieldTrigger>
        <RecordTableInlineCell.Content>
          <Command>
            {options.length > 8 && <Command.Input placeholder={t('Search')} />}
            <Command.List>
              <Command.Empty>{t('Nothing matches')}</Command.Empty>
              {options.map((option) => (
                <Command.Item
                  key={option}
                  value={option}
                  onSelect={() => {
                    if (option !== value) onSave(option);
                    setOpen(false);
                  }}
                >
                  {nameOf(option)}
                  <Combobox.Check checked={option === value} />
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </RecordTableInlineCell.Content>
      </PopoverScoped>
    </PanelField>
  );
};

export const EditCurrency = ({
  required = false,
  scope,
  value,
  onSave,
}: Pick<Row<string | null>, 'scope' | 'value' | 'onSave'> & { required?: boolean }) => {
  const { t } = useTranslation('tms');

  return (
    <EditChoice
      label="Currency"
      icon={IconCoins}
      scope={scope}
      value={value ?? ''}
      options={required ? CURRENCY_CODES : ['', ...CURRENCY_CODES]}
      names={{ '': t('None') }}
      onSave={(currency) => onSave(currency || null)}
    />
  );
};

export const EditMember = ({
  label,
  icon = IconUserCircle,
  scope,
  value,
  onSave,
}: Omit<Row<string | null>, 'icon'> & { icon?: Icon }) => {
  const { t } = useTranslation('tms');

  return (
    <PanelField label={t(label)} icon={icon} cell={false}>
      <SelectMember.Linked
        scope={scope}
        value={value}
        members={memberQueries}
        noneLabel={t('No one')}
        addLabel={t('Add')}
        emptyLabel={t('No one')}
        changeLabel={t('Change {{label}}', { label: t(label).toLowerCase() })}
        onValueChange={(next) => {
          if (next !== value) onSave(next);
        }}
      />
    </PanelField>
  );
};

export const EditMoney = ({
  currency,
  value,
  onSave,
  ...row
}: Row<number> & { currency: string }) => (
  <EditNumber
    {...row}
    value={Number(toAmountInput(value, currency))}
    format={() => money(value, currency)}
    onSave={(next) => onSave(fromAmountInput(String(next), currency))}
  />
);
