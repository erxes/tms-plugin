import { IconMessage } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { SaveForm } from '~/components/SaveForm.tsx';
import { FormTextarea } from '~/components/Forms.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type Quote = Outputs['payments']['refundQuote'];

type Selection = { bookingId: string; paymentId: string };

const refreshKeys = [orpc.bookings.key(), orpc.receipts.key(), orpc.payments.refundQuote.key()];

const ConfirmFailure = ({
  input,
  attemptId,
  onClose,
}: {
  input: Selection;
  attemptId: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();

  const release = useMutation(
    orpc.payments.confirmRefundFailure.mutationOptions(
      useAfterChange(refreshKeys, ({ released }: { released: boolean }) => {
        if (released) onClose();
      }),
    ),
  );

  return (
    <SaveForm
      save={(form) => {
        const evidence = text(form, 'evidence');

        void confirm({
          message: t('Close this failed refund attempt?'),
          options: {
            description: t(
              'Confirm the provider verified a final failure and that no money was returned. This releases the booking for a new refund.',
            ),
            okLabel: t('Close failed attempt'),
          },
        }).then(() => release.mutate({ ...input, attemptId, evidence }));
      }}
      error={release.error}
      pending={release.isPending}
      submit={t('Close failed attempt')}
      onCancel={onClose}
    >
      <FormTextarea
        icon={IconMessage}
        label={t('Provider confirmation reference')}
        name="evidence"
        minLength={3}
        maxLength={255}
        required
      />
    </SaveForm>
  );
};

export const RefundStatus = ({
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
      useAfterChange(
        refreshKeys,
        ({ settled, released }: { settled: boolean; released: boolean }) => {
          if (settled || released) onClose();
        },
      ),
    ),
  );

  const attempt = quote.activeAttempt;

  if (!attempt) return null;

  return (
    <div className="flex flex-col items-start gap-2 overflow-y-auto p-3 text-sm">
      <output>
        {quote.activeStatus === 'uncertain'
          ? t(
              'The refund may still be processing. Check Core and verify the final result with the provider before returning money.',
            )
          : t('A refund is pending. Only completed refunds count in the totals.')}
      </output>
      <ErrorText error={check.error} />
      <Button variant="outline" disabled={check.isPending} onClick={() => check.mutate(input)}>
        {t('Check refund status')}
      </Button>
      {check.data?.canConfirmFailure && (
        <ConfirmFailure input={input} attemptId={attempt.id} onClose={onClose} />
      )}
      {quote.activeStatus === 'uncertain' && (
        <>
          <p>
            {t(
              'If the provider confirms this exact amount was returned and Core has no completed refund for it, ask finance to record it as an external refund on this Core invoice. Use the reference below followed by the provider confirmation reference, then check the refund status again.',
            )}
          </p>
          <dl className="min-w-0 space-y-1 break-words">
            <dt>{t('Invoice')}</dt>
            <dd>{attempt.invoiceId}</dd>
            <dt>{t('Amount')}</dt>
            <dd>{money(attempt.amount, quote.currency)}</dd>
            <dt>{t('Refund reconciliation reference')}</dt>
            <dd>{attempt.settlementReference}</dd>
          </dl>
        </>
      )}
      {!check.data?.canConfirmFailure && (
        <Button variant="ghost" onClick={onClose}>
          {t('Back')}
        </Button>
      )}
    </div>
  );
};
