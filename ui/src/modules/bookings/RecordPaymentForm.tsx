import { IconBuildingBank, IconCoins, IconNote } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** A bank transfer that reached the account, recorded by hand: the booking counts it as paid. */
export const RecordPaymentForm = ({
  booking,
  due,
  onClose,
}: {
  booking: BookingDetail;
  due: number;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');

  const record = useMutation(
    orpc.payments.record.mutationOptions(
      useAfterChange([orpc.bookings.key(), orpc.receipts.key()], onClose),
    ),
  );

  return (
    <FormSheet title={t('Record payment')} onClose={onClose}>
      <SaveForm
        save={(form) =>
          record.mutate({
            bookingId: booking.id,
            amount: fromAmountInput(text(form, 'amount'), booking.currency),
            note: text(form, 'note'),
          })
        }
        error={record.error}
        pending={record.isPending}
        submit={t('Record payment')}
        onCancel={onClose}
      >
        <FormGroup title={t('Payment details')}>
          <FormInput
            icon={IconBuildingBank}
            label={t('Method')}
            name="method"
            value={t('Bank transfer')}
            hint={t('Open payment links for this booking are cancelled, so it is not paid twice.')}
            readOnly
          />
          <FormInput
            icon={IconCoins}
            label={t('Amount')}
            name="amount"
            hint={t('In {{currency}}.', { currency: booking.currency })}
            required
            type="number"
            step="any"
            min={0}
            defaultValue={toAmountInput(due, booking.currency)}
          />
          <FormInput
            icon={IconNote}
            label={t('Note')}
            name="note"
            hint={t('record-payment-note', 'Who sent it, or the bank’s reference.')}
            maxLength={200}
          />
        </FormGroup>
      </SaveForm>
    </FormSheet>
  );
};
