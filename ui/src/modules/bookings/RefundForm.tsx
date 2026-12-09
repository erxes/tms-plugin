import { IconCoins, IconMessage } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Button,
  PanelSection,
  amountStep,
  fromAmountInput,
  toAmountInput,
  useConfirm,
} from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormCheck } from '~/components/CheckFields.tsx';
import { FormInput, FormTextarea } from '~/components/Forms.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Loaded } from '~/components/Panel.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { BookingDetail, Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type Quote = Outputs['payments']['refundQuote'];

interface Selection {
  bookingId: string;
  paymentId: string;
}

const refreshKeys = [orpc.bookings.key(), orpc.receipts.key(), orpc.payments.refundQuote.key()];

const Totals = ({ quote }: { quote: Quote }) => {
  const { t } = useTranslation('tms');
  const show = (amount: number) => money(amount, quote.currency);

  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
      <dt>{t('Total paid')}</dt>
      <dd>{show(quote.totalPaid)}</dd>
      {quote.authorized !== null && (
        <>
          <dt>{t('Authorized by cancellation policy')}</dt>
          <dd>{show(quote.authorized)}</dd>
        </>
      )}
      <dt>{t('Refunds completed')}</dt>
      <dd>{show(quote.refunded)}</dd>
      {quote.remaining !== null && (
        <>
          <dt>{t('Refund due')}</dt>
          <dd>{show(quote.remaining)}</dd>
        </>
      )}
      <dt>{t('Refundable on this payment')}</dt>
      <dd>{show(quote.paymentRefundable)}</dd>
    </dl>
  );
};

const RefundStatus = ({
  input,
  quote,
  onClose,
}: {
  input: Selection;
  quote: Quote;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');

  const check = useMutation(
    orpc.payments.checkRefund.mutationOptions(
      useAfterChange(refreshKeys, ({ settled }: { settled: boolean }) => {
        if (settled) onClose();
      }),
    ),
  );

  return (
    <div className="flex flex-col items-start gap-2 text-sm">
      <output>
        {quote.activeStatus === 'uncertain' || check.data?.settled === false
          ? t(
              'Refund outcome unconfirmed. Verify it with the payment provider before returning any more money.',
            )
          : t('A refund is pending. Only completed refunds count in the totals.')}
      </output>
      <ErrorText error={check.error} />
      <div className="flex gap-2">
        <Button variant="outline" disabled={check.isPending} onClick={() => check.mutate(input)}>
          {t('Check refund status')}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {t('Back')}
        </Button>
      </div>
    </div>
  );
};

const useRefundSubmission = ({
  input,
  quote,
  onClose,
  reload,
  amount,
  manual,
}: {
  input: Selection;
  quote: Quote;
  onClose: () => void;
  reload: () => void;
  amount: number;
  manual: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const last = useRef<{ signature: string; requestId: string } | null>(null);
  const handlers = useAfterChange(refreshKeys, onClose);

  const refund = useMutation(
    orpc.payments.refund.mutationOptions({
      ...handlers,
      onError: (error) => {
        handlers.onError(error);
        reload();
      },
    }),
  );

  const shown = money(amount, quote.currency);

  const unsupported =
    quote.gateway === 'none' || (quote.gateway === 'full' && amount !== quote.paymentRefundable);

  const submit = (form: FormData) => {
    if ((!manual && unsupported) || amount < 1 || amount > quote.maximum) return;

    const reason = text(form, 'reason');
    const signature = JSON.stringify([amount, manual, reason]);

    if (last.current?.signature !== signature) {
      last.current = { signature, requestId: crypto.randomUUID() };
    }

    const { requestId } = last.current;

    void confirm({
      message: manual
        ? t('Record an external refund of {{amount}}?', { amount: shown })
        : t('Refund {{amount}} through the payment provider?', { amount: shown }),
      options: {
        description: manual
          ? t('Confirm this amount has already been returned by bank transfer or in cash.')
          : t('This sends the refund to the original payment provider.'),
        okLabel: manual ? t('Record refund') : t('Refund'),
      },
    }).then(() =>
      refund.mutate({
        ...input,
        amount,
        manual,
        reason,
        requestId,
        cancellation: quote.authorized !== null,
      }),
    );
  };

  return { refund, submit, unsupported };
};

const EnterRefund = ({
  input,
  quote,
  onClose,
  reload,
}: {
  input: Selection;
  quote: Quote;
  onClose: () => void;
  reload: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [manual, setManual] = useState(false);
  const [amountText, setAmountText] = useState(() => toAmountInput(quote.maximum, quote.currency));

  const { refund, submit, unsupported } = useRefundSubmission({
    input,
    quote,
    onClose,
    reload,
    amount: fromAmountInput(amountText, quote.currency),
    manual,
  });

  return (
    <SaveForm
      save={submit}
      error={refund.error}
      pending={refund.isPending}
      submit={t('Review refund')}
      onCancel={onClose}
    >
      <FormInput
        icon={IconCoins}
        label={t('Proposed refund amount')}
        name="amount"
        type="number"
        required
        step={amountStep(quote.currency)}
        min={amountStep(quote.currency)}
        max={toAmountInput(quote.maximum, quote.currency)}
        value={amountText}
        onChange={(event) => setAmountText(event.target.value)}
      />
      <FormCheck
        icon={IconCoins}
        label={t('Paid back outside erxes')}
        name="paidBack"
        onChange={setManual}
        hint={t('Use this only after returning the money by bank transfer or in cash.')}
      />
      {!manual && unsupported && (
        <output className="text-sm">
          {quote.requiresExternalSettlement
            ? t(
                'This provider can leave refunds pending. Record an external refund only after confirming settlement.',
              )
            : t(
                'The provider cannot refund this amount. A completed bank transfer or cash refund can be recorded separately.',
              )}
        </output>
      )}
      <FormTextarea
        icon={IconMessage}
        label={t('Reason')}
        name="reason"
        required
        rows={3}
        maxLength={255}
      />
    </SaveForm>
  );
};

export const RefundForm = ({
  booking,
  paymentId,
  onClose,
}: {
  booking: BookingDetail;
  paymentId: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const input = { bookingId: booking.id, paymentId };
  const query = useQuery(orpc.payments.refundQuote.queryOptions({ input }));

  return (
    <PanelSection title={t('Refund')}>
      <Loaded query={query}>
        {(quote) => (
          <>
            <Totals quote={quote} />
            {quote.remaining !== null && quote.remaining > quote.paymentRefundable && (
              <p className="text-sm text-muted-foreground">
                {t(
                  'This payment cannot cover the full refund due. Use another eligible payment for the balance.',
                )}
              </p>
            )}
            {quote.activeStatus ? (
              <RefundStatus input={input} quote={quote} onClose={onClose} />
            ) : quote.maximum > 0 ? (
              <EnterRefund
                input={input}
                quote={quote}
                onClose={onClose}
                reload={() => void query.refetch()}
              />
            ) : (
              <div className="flex flex-col items-start gap-2 text-sm">
                <p>{t('No refund is available on this payment.')}</p>
                <Button variant="ghost" onClick={onClose}>
                  {t('Back')}
                </Button>
              </div>
            )}
          </>
        )}
      </Loaded>
    </PanelSection>
  );
};
