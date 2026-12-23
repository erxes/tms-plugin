import { IconTicket, IconNotes } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { OptionalSection, MoreFields } from '~/components/OptionalSection.tsx';
import { FormInput, FormTextarea } from '~/components/Forms.tsx';

export const BookingNotes = ({
  allowPromo = true,
  code,
  notes,
}: {
  allowPromo?: boolean;
  code?: string;
  notes?: string;
}) => {
  const { t } = useTranslation('tms');

  return (
    <MoreFields>
      <OptionalSection
        filled={!!(notes || code)}
        label={allowPromo ? t('Promo code and notes') : t('Notes')}
        icon={allowPromo ? IconTicket : IconNotes}
      >
        {allowPromo && (
          <FormInput
            defaultValue={code}
            label={t('Promo code')}
            icon={IconTicket}
            name="promoCode"
            hint={t('Its terms come off the price after any discount.')}
            maxLength={40}
          />
        )}
        <FormTextarea
          defaultValue={notes}
          label={t('Notes')}
          icon={IconNotes}
          name="notes"
          rows={2}
        />
      </OptionalSection>
    </MoreFields>
  );
};
