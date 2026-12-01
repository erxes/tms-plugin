import type { Icon } from '@tabler/icons-react';
import {
  Button,
  fromAmountInput,
  InputGroup,
  PanelField,
  PanelFieldTrigger,
  PopoverScoped,
  RecordTableInlineCell,
  Select,
  toAmountInput,
} from 'erxes-ui';
import { type Ref, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { money } from '~/lib/format.ts';

export type PaymentTerms = Outputs['settings']['get']['paymentTerms'];

type DepositKind = PaymentTerms['depositKind'];

/** The terms as typed: numbers stay text until they are saved. */
export interface TermsDraft {
  depositKind: DepositKind;
  deposit: string;
  balanceDaysBefore: string;
  installments: string;
}

const KINDS: DepositKind[] = ['percent', 'per_passenger'];

const MAX = { percent: 100, balanceDaysBefore: 365, installments: 24 };

const whole = (text: string, max: number) => {
  const value = Number(text);

  return text.trim() !== '' && Number.isInteger(value) && value >= 0 && value <= max ? value : null;
};

export const draftOf = (terms: PaymentTerms, currency: string): TermsDraft => ({
  depositKind: terms.depositKind,
  deposit:
    terms.depositKind === 'percent'
      ? String(terms.deposit)
      : toAmountInput(terms.deposit, currency),
  balanceDaysBefore: String(terms.balanceDaysBefore),
  installments: String(terms.installments),
});

const depositOf = (draft: TermsDraft, currency: string) => {
  if (draft.depositKind === 'percent') return whole(draft.deposit, MAX.percent);

  const amount = Number(draft.deposit);

  return draft.deposit.trim() !== '' && Number.isFinite(amount) && amount >= 0
    ? fromAmountInput(draft.deposit, currency)
    : null;
};

type Translate = ReturnType<typeof useTranslation<'tms'>>['t'];

export const termsProblem = (draft: TermsDraft, currency: string, t: Translate) => {
  if (depositOf(draft, currency) === null) {
    return draft.depositKind === 'percent'
      ? t('Use a whole percent from 0 to 100')
      : t('Enter the deposit for each passenger');
  }

  if (whole(draft.balanceDaysBefore, MAX.balanceDaysBefore) === null) {
    return t('Days must be a whole number from 0 to {{max}}', { max: MAX.balanceDaysBefore });
  }

  if (whole(draft.installments, MAX.installments) === null) {
    return t('Installments must be a whole number from 0 to {{max}}', { max: MAX.installments });
  }

  return undefined;
};

export const termsOf = (draft: TermsDraft, currency: string): PaymentTerms => ({
  depositKind: draft.depositKind,
  deposit: depositOf(draft, currency) ?? 0,
  balanceDaysBefore: Number(draft.balanceDaysBefore),
  installments: Number(draft.installments),
});

export const termsSummary = (terms: PaymentTerms, currency: string, t: Translate) => {
  const deposit =
    terms.depositKind === 'percent'
      ? t('{{percent}}% deposit', { percent: terms.deposit })
      : t('{{amount}} deposit a passenger', { amount: money(terms.deposit, currency) });

  return [
    terms.deposit > 0 ? deposit : t('No deposit'),
    terms.installments > 0 && t('{{count}} installments', { count: terms.installments }),
    t('balance {{count}} days before', { count: terms.balanceDaysBefore }),
  ]
    .filter(Boolean)
    .join(' · ');
};

const NumberInput = ({
  label,
  unit,
  value,
  onChange,
  inputRef,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}) => (
  <InputGroup className="w-56">
    <InputGroup.Input
      ref={inputRef}
      aria-label={label}
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
    <InputGroup.Addon align="end">{unit}</InputGroup.Addon>
  </InputGroup>
);

/** Deposit, installments and when the balance is due: the fields of one set of terms. */
export const TermsFields = ({
  draft,
  currency,
  onChange,
  inputRef,
}: {
  draft: TermsDraft;
  currency: string;
  onChange: (draft: TermsDraft) => void;
  /** Takes the focus when the terms are wrong. */
  inputRef?: Ref<HTMLInputElement>;
}) => {
  const { t } = useTranslation('tms');

  const set = (field: keyof TermsDraft) => (value: string) =>
    onChange({ ...draft, [field]: value });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={draft.depositKind}
          onValueChange={(kind: DepositKind) =>
            onChange({ ...draft, depositKind: kind, deposit: '0' })
          }
        >
          <Select.Trigger aria-label={t('Deposit kind')} className="w-44">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {KINDS.map((kind) => (
              <Select.Item key={kind} value={kind}>
                {kind === 'percent' ? t('Share of the total') : t('Amount a passenger')}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
        <NumberInput
          label={t('Deposit')}
          unit={draft.depositKind === 'percent' ? '%' : currency}
          value={draft.deposit}
          onChange={set('deposit')}
          inputRef={inputRef}
        />
      </div>
      <NumberInput
        label={t('Installments')}
        unit={t('installments')}
        value={draft.installments}
        onChange={set('installments')}
      />
      <NumberInput
        label={t('Balance due')}
        unit={t('days before the start')}
        value={draft.balanceDaysBefore}
        onChange={set('balanceDaysBefore')}
      />
    </div>
  );
};

interface TermsEditor {
  value: PaymentTerms | null;
  currency: string;
  /** What applies without terms here: "the Settings terms", "the tour's terms". */
  fallback: string;
  onSave: (next: PaymentTerms | null) => void;
}

const TermsPopover = ({
  value,
  currency,
  fallback,
  onSave,
  onClose,
}: TermsEditor & { onClose: () => void }) => {
  const { t } = useTranslation('tms');

  const [draft, setDraft] = useState(() =>
    draftOf(
      value ?? { depositKind: 'percent', deposit: 0, balanceDaysBefore: 0, installments: 0 },
      currency,
    ),
  );

  const problem = termsProblem(draft, currency, t);

  return (
    <div className="flex w-96 max-w-full flex-col gap-3 p-3">
      <div className="flex flex-col gap-1">
        <h4 className="text-sm font-medium">{t('Payment terms')}</h4>
        <p className="text-xs text-muted-foreground">
          {t('These replace {{fallback}} for new bookings here.', { fallback })}
        </p>
      </div>
      <TermsFields draft={draft} currency={currency} onChange={setDraft} />
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex items-center justify-end gap-2">
        {value && (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto"
            onClick={() => {
              onSave(null);
              onClose();
            }}
          >
            {t('Use {{fallback}}', { fallback })}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          type="button"
          disabled={Boolean(problem)}
          onClick={() => {
            onSave(termsOf(draft, currency));
            onClose();
          }}
        >
          {t('Save')}
        </Button>
      </div>
    </div>
  );
};

/** A panel row overriding the payment terms of a tour or a channel. */
export const EditTerms = ({
  label,
  icon,
  scope,
  ...editor
}: TermsEditor & { label: string; icon: Icon; scope: string }) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);

  return (
    <PanelField
      label={t(label)}
      icon={icon}
      placeholder={
        editor.value ? undefined : t('Same as {{fallback}}', { fallback: editor.fallback })
      }
    >
      <PopoverScoped scope={scope} open={open} onOpenChange={setOpen}>
        <PanelFieldTrigger>
          {editor.value && termsSummary(editor.value, editor.currency, t)}
        </PanelFieldTrigger>
        <RecordTableInlineCell.Content className="w-auto">
          {open && <TermsPopover {...editor} onClose={() => setOpen(false)} />}
        </RecordTableInlineCell.Content>
      </PopoverScoped>
    </PanelField>
  );
};
