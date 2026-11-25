import { ACCOUNT_BANKS } from '@erxes/core-contract/mongolianBanks';
import { IconAlertCircle } from '@tabler/icons-react';
import { Form, Input, Label, Select, Switch } from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';

type Account = NonNullable<Outputs['settings']['payments']['bankTransfer']>;

const EMPTY: Account = { offered: false, bankCode: null, accountNumber: '', recipient: '' };

type Field = 'bankCode' | 'accountNumber' | 'recipient';

/** The fields still empty while the block is offered: it is saved once they are filled. */
const missingOf = (account: Account): Field[] =>
  account.offered
    ? (['bankCode', 'accountNumber', 'recipient'] as const).filter((field) => !account[field])
    : [];

const Row = ({
  id,
  label,
  missing,
  children,
}: {
  id: string;
  label: string;
  missing: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {missing && (
        // The red is the icon's: shown while the card is open, red text on the card falls below 4.5:1.
        <p id={`${id}-missing`} className="flex items-center gap-1.5 text-sm text-foreground">
          <IconAlertCircle aria-hidden className="size-4 shrink-0 text-destructive" />
          {t('bank-transfer-needed', 'Needed to offer bank transfer.')}
        </p>
      )}
    </div>
  );
};

/** The bank, the account number and the recipient. */
const AccountFields = ({
  draft,
  disabled,
  onType,
  onCommit,
}: {
  draft: Account;
  disabled: boolean;
  onType: (next: Account) => void;
  onCommit: (next: Account) => void;
}) => {
  const { t, i18n } = useTranslation('tms');
  const ids = { bankCode: useId(), accountNumber: useId(), recipient: useId() };
  const missing = missingOf(draft);

  const bankName = (code: unknown) => {
    const bank = ACCOUNT_BANKS.find((item) => item.code === code);

    if (!bank) return t('Pick a bank');

    return i18n.language === 'mn' ? bank.nameMn : bank.name;
  };

  const invalid = (field: Field) =>
    missing.includes(field)
      ? { 'aria-invalid': true, 'aria-describedby': `${ids[field]}-missing` }
      : {};

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Row id={ids.bankCode} label={t('Bank')} missing={missing.includes('bankCode')}>
        <Select
          value={draft.bankCode ?? ''}
          disabled={disabled}
          onValueChange={(bankCode) => {
            if (typeof bankCode === 'string') onCommit({ ...draft, bankCode });
          }}
        >
          <Select.Trigger id={ids.bankCode} {...invalid('bankCode')}>
            <Select.Value>{bankName}</Select.Value>
          </Select.Trigger>
          <Select.Content align="start">
            {ACCOUNT_BANKS.map((bank) => (
              <Select.Item key={bank.code} value={bank.code}>
                {bankName(bank.code)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </Row>
      <Row
        id={ids.accountNumber}
        label={t('Account number')}
        missing={missing.includes('accountNumber')}
      >
        <Input
          id={ids.accountNumber}
          inputMode="numeric"
          autoComplete="off"
          maxLength={30}
          value={draft.accountNumber}
          disabled={disabled}
          onChange={(event) =>
            onType({ ...draft, accountNumber: event.target.value.replaceAll(/\D/g, '') })
          }
          onBlur={() => onCommit(draft)}
          {...invalid('accountNumber')}
        />
      </Row>
      <Row id={ids.recipient} label={t('Recipient')} missing={missing.includes('recipient')}>
        <Input
          id={ids.recipient}
          autoComplete="off"
          maxLength={120}
          value={draft.recipient}
          disabled={disabled}
          onChange={(event) => onType({ ...draft, recipient: event.target.value })}
          onBlur={() => onCommit({ ...draft, recipient: draft.recipient.trim() })}
          {...invalid('recipient')}
        />
      </Row>
    </div>
  );
};

/**
 * The bank account customers transfer to, under the Payments card: the Tours default, or a sales
 * channel's own (`value` null: the Tours default). The switch and the bank save at once, a typed
 * field when it loses focus; while it is offered, it saves once every field is filled.
 */
export const BankTransferCard = ({
  value,
  forChannel,
  disabled,
  onChange,
}: {
  value: Account | null;
  forChannel: boolean;
  disabled: boolean;
  onChange: (account: Account) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const [draft, setDraft] = useState<Account>(value ?? EMPTY);

  const commit = (next: Account) => {
    setDraft(next);

    const before = value ?? EMPTY;

    const changed = (['offered', 'bankCode', 'accountNumber', 'recipient'] as const).some(
      (field) => next[field] !== before[field],
    );

    if (changed && !missingOf(next).length) {
      onChange(next);
    }
  };

  return (
    <Form.Section
      title={t('Bank transfer')}
      description={
        forChannel && !value
          ? t('bank-transfer-tours-default', 'Not set here: the Tours default applies.')
          : undefined
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor={id}>{t('Offer')}</Label>
          <Switch
            id={id}
            checked={draft.offered}
            disabled={disabled}
            onCheckedChange={(offered) => commit({ ...draft, offered })}
          />
        </div>
        <AccountFields draft={draft} disabled={disabled} onType={setDraft} onCommit={commit} />
        <p className="text-sm text-muted-foreground">
          {t(
            'bank-transfer-hint',
            'Customers transfer to this account; staff confirm the payment once the money arrives.',
          )}
        </p>
      </div>
    </Form.Section>
  );
};
