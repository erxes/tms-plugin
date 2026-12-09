import { memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconUserCircle } from '@tabler/icons-react';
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
  TextField,
  toIsoDay,
  fromAmountInput,
  toAmountInput,
} from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { itemsOf } from '~/lib/form.ts';
import { day, label as labelOf, money } from '~/lib/format.ts';
import {
  RefundRules,
  type RefundTier,
  refundProblem,
  refundSummary,
  rowsOf,
  tiersOf,
} from './RefundRules.tsx';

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
  <EditText {...row} value={value.join(', ')} onSave={(next) => onSave(itemsOf(next))} />
);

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

/** One of `options`; a `value` of null shows as empty until one is picked. */
export const EditChoice = <T extends string>({
  label,
  icon,
  scope,
  value,
  onSave,
  options,
}: Omit<Row<T>, 'value'> & { value: T | null; options: readonly T[] }) => {
  const { t } = useTranslation('tms');
  const empty = useEmpty();
  const [open, setOpen] = useState(false);

  return (
    <PanelField label={t(label)} icon={icon}>
      <PopoverScoped scope={scope} open={open} onOpenChange={setOpen}>
        <PanelFieldTrigger>{value === null ? empty : labelOf(value)}</PanelFieldTrigger>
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
                  {labelOf(option)}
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

const RefundEditor = ({
  value,
  onSave,
  onClose,
}: {
  value: RefundTier[];
  onSave: (next: RefundTier[]) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [rows, setRows] = useState(() => rowsOf(value));
  const problem = refundProblem(rows, t);

  return (
    <div className="flex w-96 max-w-full flex-col gap-3 p-3">
      <div className="flex flex-col gap-1">
        <h4 className="text-sm font-medium">{t('Refund rules for this tour')}</h4>
        <p className="text-xs text-muted-foreground">
          {t(
            'These replace the rules in Settings for this tour. Without any, it uses the Settings rules.',
          )}
        </p>
      </div>
      <RefundRules
        rows={rows}
        whenEmpty={t('No rules here, so the Settings rules apply.')}
        onChange={setRows}
      />
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        {value.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto"
            onClick={() => {
              onSave([]);
              onClose();
            }}
          >
            {t('Use Settings rules')}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          type="button"
          disabled={Boolean(problem)}
          onClick={() => {
            onSave(tiersOf(rows));
            onClose();
          }}
        >
          {t('Save')}
        </Button>
      </div>
    </div>
  );
};

export const EditRefunds = ({ label, icon, scope, value, onSave }: Row<RefundTier[]>) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);

  return (
    <PanelField
      label={t(label)}
      icon={icon}
      placeholder={value.length ? undefined : t('Same as Settings')}
    >
      <PopoverScoped scope={scope} open={open} onOpenChange={setOpen}>
        <PanelFieldTrigger>{refundSummary(value, t)}</PanelFieldTrigger>
        <RecordTableInlineCell.Content className="w-auto">
          {open && <RefundEditor value={value} onSave={onSave} onClose={() => setOpen(false)} />}
        </RecordTableInlineCell.Content>
      </PopoverScoped>
    </PanelField>
  );
};
