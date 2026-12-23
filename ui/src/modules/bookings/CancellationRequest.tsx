import { IconCalendarEvent, IconMessage, IconReceiptRefund } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from '~/components/Panel.tsx';
import { ReasonForm } from '~/components/ReasonForm.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { dateTime, money } from '~/lib/format.ts';
import { notifySuccess, useAfterChange, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

export const useCancellationNotice = (onDone?: () => void) => {
  const { t } = useTranslation('tms');

  return ({ refundDue, currency }: { refundDue: number; currency: string }) => {
    onDone?.();
    notifySuccess(
      refundDue > 0
        ? t('Cancelled. Refund due: {{amount}}', { amount: money(refundDue, currency) })
        : t('Cancelled'),
    );
  };
};

const keys = [orpc.bookings.key(), orpc.departures.key(), orpc.cancellationRequests.key()];

/**
 * The traveller's waiting request to cancel, on their booking: what they said and the refund the
 * policy gave then. Approving cancels the booking as Cancel booking does, with today's share;
 * declining keeps it, with a note they see.
 */
export const CancellationRequest = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [declining, setDeclining] = useState(false);

  const requests = useQuery(
    orpc.cancellationRequests.list.queryOptions({
      input: { bookingId: booking.id, status: 'pending' },
    }),
  );

  const approve = useMutation(
    orpc.cancellationRequests.approve.mutationOptions(
      useChangeEffects(keys, useCancellationNotice()),
    ),
  );

  const decline = useMutation(
    orpc.cancellationRequests.decline.mutationOptions(
      useAfterChange(keys, () => setDeclining(false)),
    ),
  );

  const [request] = requests.data ?? [];

  if (!request) return null;

  if (declining) {
    return (
      <ReasonForm
        title={t('Decline the request to cancel {{number}}', { number: booking.number })}
        submit={t('Decline request')}
        mutation={decline}
        onSubmit={(note) => decline.mutate({ id: request.id, note })}
        onCancel={() => setDeclining(false)}
      />
    );
  }

  const decides = can('tms.booking.cancel');

  return (
    <PanelSection title={t('Cancellation requested')}>
      <Field label="Asked" icon={IconCalendarEvent}>
        {dateTime(request.createdAt)}
      </Field>
      <Field label="Reason" icon={IconMessage}>
        {request.reason || t('No reason given')}
      </Field>
      <Field label="Estimated refund" icon={IconReceiptRefund}>
        {t('{{amount}} ({{percent}}%) when asked; worked out again on approval', {
          amount: money(request.estimatedRefund, booking.currency),
          percent: request.estimatedRefundPercent,
        })}
      </Field>
      {approve.error && <p className="px-4 text-sm text-destructive">{approve.error.message}</p>}
      {decides && (
        <div className="flex flex-wrap gap-2 px-4 pb-3">
          <Button
            variant="destructive"
            disabled={approve.isPending}
            onClick={() => approve.mutate({ id: request.id })}
          >
            {t('Approve and cancel')}
          </Button>
          <Button variant="outline" onClick={() => setDeclining(true)}>
            {t('Decline')}
          </Button>
        </div>
      )}
    </PanelSection>
  );
};
