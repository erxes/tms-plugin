import { memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconUserCircle } from '@tabler/icons-react';
import {
  Combobox,
  Command,
  DatePicker,
  NumberField,
  PanelField,
  PanelFieldTrigger,
  PopoverScoped,
  RecordTableInlineCell,
  SelectMember,
  TextField,
  toIsoDay,
} from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { day, label as labelOf, money, toMajor, toMinor } from '../lib/format.ts';

interface Row<T> {
  label: string;
  icon: Icon;
  scope: string;
  value: T;
  onSave: (next: T) => void;
}

export const Editable = ({ editable, children }: { editable: boolean; children: ReactNode }) => (
  <fieldset
    disabled={!editable}
    className="contents [&_button:disabled]:cursor-default [&_button:disabled]:opacity-100"
  >
    {children}
  </fieldset>
);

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

export const EditList = ({ value, onSave, ...row }: Row<string[]>) => (
  <EditText
    {...row}
    value={value.join(', ')}
    onSave={(next) =>
      onSave(
        next
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
      )
    }
  />
);

export const EditNumber = ({
  label,
  icon,
  scope,
  value,
  onSave,
  format,
}: Row<number | null> & { format?: (value: number) => string }) => {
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
          const next = saved === 0 ? null : saved;

          if (next !== value) onSave(next);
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

export const EditChoice = <T extends string>({
  label,
  icon,
  scope,
  value,
  onSave,
  options,
}: Row<T> & { options: readonly T[] }) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);

  return (
    <PanelField label={t(label)} icon={icon}>
      <PopoverScoped scope={scope} open={open} onOpenChange={setOpen}>
        <PanelFieldTrigger>{t(labelOf(value))}</PanelFieldTrigger>
        <RecordTableInlineCell.Content>
          <Command>
            <Command.List>
              {options.map((option) => (
                <Command.Item
                  key={option}
                  value={option}
                  onSelect={() => {
                    if (option !== value) onSave(option);
                    setOpen(false);
                  }}
                >
                  {t(labelOf(option))}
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

export const EditMember = ({
  label,
  icon = IconUserCircle,
  scope,
  value,
  onSave,
}: Omit<Row<string | null>, 'icon'> & { icon?: Icon }) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const empty = useEmpty();

  return (
    <PanelField label={t(label)} icon={icon} htmlFor={id} placeholder={value ? undefined : empty}>
      <SelectMember.InlineCell
        id={id}
        scope={scope}
        value={value}
        placeholder={value ? t(label) : ''}
        variant="field"
        members={memberQueries}
        noneLabel={t('No one')}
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
    value={toMajor(value, currency)}
    format={() => money(value, currency)}
    onSave={(next) => onSave(toMinor(String(next ?? 0), currency))}
  />
);
