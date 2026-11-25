import { useIsFetching, useMutation, useQuery } from '@tanstack/react-query';
import { Form, Label, Skeleton, Switch } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { BankTransferCard } from './BankTransferCard.tsx';
import { EbarimtPicker } from './EbarimtPicker.tsx';
import { GatewayList } from './GatewayList.tsx';

type Choice = Omit<Inputs['settings']['setPayments'], 'channelId'>;

const NONE: Choice = { gatewayIds: [], ebarimtId: null, bankTransfer: null };

/** A channel's "Use own settings" switch: off, it uses the Tours default. */
const OwnSwitch = ({
  on,
  disabled,
  onChange,
}: {
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <Label htmlFor={id}>{t('Use own settings')}</Label>
        {!on && (
          <span className="text-xs text-muted-foreground">{t('Uses the Tours default')}</span>
        )}
      </div>
      <Switch id={id} checked={on} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
};

type Payments = Outputs['settings']['payments'];

/** The payment accounts and the eBarimt config, and a channel's "Use own settings" switch. */
const PaymentsSection = ({
  channelId,
  own,
  disabled,
  gateways,
  ebarimtConfigs,
  shown,
  onOwn,
  onChange,
}: Pick<Payments, 'gateways' | 'ebarimtConfigs'> & {
  channelId: string | undefined;
  own: boolean;
  disabled: boolean;
  shown: Choice;
  onOwn: (on: boolean) => void;
  onChange: (next: Choice) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Payments')}
      description={t(
        'payments-hint',
        'How customers pay here and which eBarimt config issues the receipts.',
      )}
    >
      <div className="flex flex-col gap-5">
        {channelId && <OwnSwitch on={own} disabled={disabled} onChange={onOwn} />}
        {own && (
          <>
            <GatewayList
              gateways={gateways}
              picked={shown.gatewayIds}
              disabled={disabled}
              fallback={
                channelId
                  ? t('gateways-tours-default', 'None picked: the Tours default.')
                  : t('gateways-org-default', 'None picked: the organisation’s default gateway.')
              }
              onChange={(gatewayIds) => onChange({ ...shown, gatewayIds })}
            />
            <EbarimtPicker
              configs={ebarimtConfigs}
              value={shown.ebarimtId}
              disabled={disabled}
              fallback={channelId ? t('Tours default') : t('Organisation default')}
              onChange={(ebarimtId) => onChange({ ...shown, ebarimtId })}
            />
          </>
        )}
      </div>
    </Form.Section>
  );
};

/**
 * Settings › Payments: the payment accounts, the eBarimt config and the bank-transfer account of
 * the Tours default, or of one sales channel (`channelId`), which uses the Tours default until it
 * has its own. Each change saves at once; the saves run one after another, so a quick second click
 * is never lost.
 */
export const PaymentsCard = ({
  channelId,
  editable,
}: {
  channelId: string | undefined;
  editable: boolean;
}) => {
  const query = useQuery(orpc.settings.payments.queryOptions({ input: { channelId } }));

  const save = useMutation({
    ...orpc.settings.setPayments.mutationOptions(
      useAfterChange([orpc.settings.key(), orpc.payments.key()]),
    ),
    scope: { id: `tms-payments:${channelId ?? 'tours'}` },
  });

  const refreshing = useIsFetching({ queryKey: orpc.settings.key() }) > 0;
  const [draft, setDraft] = useState<Choice>();
  const [ownOn, setOwnOn] = useState(false);

  if (query.error) return <ErrorText error={query.error} />;

  if (!query.data) return <Skeleton className="h-64 w-full" />;

  const { gateways, ebarimtConfigs, ...stored } = query.data;
  const shown = draft && (save.isPending || refreshing) ? draft : stored;

  const hasOwn =
    shown.gatewayIds.length > 0 || shown.ebarimtId !== null || shown.bankTransfer !== null;

  const own = !channelId || hasOwn || ownOn;
  const disabled = !editable;

  const change = (next: Choice) => {
    setDraft(next);
    save.mutate({ channelId, ...next });
  };

  const switchOwn = (on: boolean) => {
    setOwnOn(on);

    if (!on && hasOwn) change(NONE);
  };

  return (
    <>
      <PaymentsSection
        channelId={channelId}
        own={own}
        disabled={disabled}
        gateways={gateways}
        ebarimtConfigs={ebarimtConfigs}
        shown={shown}
        onOwn={switchOwn}
        onChange={change}
      />
      {own && (
        <BankTransferCard
          value={shown.bankTransfer}
          forChannel={Boolean(channelId)}
          disabled={disabled}
          onChange={(bankTransfer) => change({ ...shown, bankTransfer })}
        />
      )}
      <ErrorText error={save.error} />
    </>
  );
};
