import { useIsFetching, useMutation, useQuery } from '@tanstack/react-query';
import { Form, Label, Skeleton, Switch } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import type { Inputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { EbarimtPicker } from './EbarimtPicker.tsx';
import { GatewayList } from './GatewayList.tsx';

type Choice = Omit<Inputs['settings']['setPayments'], 'channelId'>;

const NONE: Choice = { gatewayIds: [], ebarimtId: null };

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

/**
 * Settings › Payments: the payment accounts and the eBarimt config of the Tours default, or of
 * one sales channel (`channelId`), which uses the Tours default until it has its own. Each change
 * saves at once; the saves run one after another, so a quick second click is never lost.
 */
export const PaymentsCard = ({
  channelId,
  editable,
}: {
  channelId: string | undefined;
  editable: boolean;
}) => {
  const { t } = useTranslation('tms');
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
  const hasOwn = shown.gatewayIds.length > 0 || shown.ebarimtId !== null;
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
    <Form.Section
      title={t('Payments')}
      description={t(
        'payments-hint',
        'How customers pay here and which eBarimt config issues the receipts.',
      )}
    >
      <div className="flex flex-col gap-5">
        {channelId && <OwnSwitch on={own} disabled={disabled} onChange={switchOwn} />}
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
              onChange={(gatewayIds) => change({ ...shown, gatewayIds })}
            />
            <EbarimtPicker
              configs={ebarimtConfigs}
              value={shown.ebarimtId}
              disabled={disabled}
              fallback={channelId ? t('Tours default') : t('Organisation default')}
              onChange={(ebarimtId) => change({ ...shown, ebarimtId })}
            />
          </>
        )}
      </div>
    </Form.Section>
  );
};
