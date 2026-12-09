import { IconFingerprint, IconUser } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

export const BookingRecovery = ({
  booking,
  onDone,
}: {
  booking: BookingDetail;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const issue = useMutation(orpc.bookings.issueRecovery.mutationOptions());

  return (
    <PanelSection title={t('Recover booking {{number}}', { number: booking.number })}>
      {issue.data ? (
        <div className="flex flex-col gap-2">
          <p>
            {t(
              'Give this code privately to the verified traveller. They must enter it under My bookings on this channel’s website.',
            )}
          </p>
          <output className="break-all font-mono">{issue.data.code}</output>
          <p>{t('Code expires {{time}}', { time: dateTime(issue.data.expiresAt) })}</p>
        </div>
      ) : (
        <SaveForm
          save={(form) => {
            if (form.get('verified') !== 'on') return;
            issue.mutate({
              id: booking.id,
              customerId: text(form, 'customerId'),
              verificationReference: text(form, 'verificationReference'),
              verified: true,
            });
          }}
          pending={issue.isPending}
          error={issue.error}
          submit={t('Issue recovery code')}
          onCancel={onDone}
        >
          <p>
            {t(
              'Check the original booking and verify the traveller through your office procedure. Confirm the customer record for their account on this booking’s portal.',
            )}
          </p>
          <FormInput
            name="customerId"
            icon={IconUser}
            label={t('Verified account customer ID')}
            required
          />
          <FormInput
            name="verificationReference"
            icon={IconFingerprint}
            label={t('Verification case reference')}
            hint={t('Use an internal case reference without personal information.')}
            required
          />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="verified" required />
            {t('I verified this traveller, booking and portal account.')}
          </label>
        </SaveForm>
      )}
    </PanelSection>
  );
};
