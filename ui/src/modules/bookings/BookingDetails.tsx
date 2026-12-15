import { IconHash, IconNotes, IconPercentage, IconTicket, IconUserStar } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Editable, EditMoney, EditText } from '~/components/EditFields.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail, Inputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

export const BookingDetails = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const live = ['pending', 'on_hold', 'confirmed'].includes(booking.status);
  const open = ['pending', 'on_hold'].includes(booking.status);
  const scope = `${BOOKING}.${booking.id}`;

  const update = useMutation(
    orpc.bookings.update.mutationOptions(
      useAfterChange([orpc.bookings.key(), orpc.departures.key()]),
    ),
  );

  const save = (fields: Omit<Inputs['bookings']['update'], 'id'>) =>
    update.mutate({ id: booking.id, ...fields });

  return (
    <PanelSection title={t('Details')}>
      <Editable editable={can('tms.booking.manage') && live}>
        <EditText
          label="Agent"
          icon={IconUserStar}
          scope={`${scope}.agentName`}
          value={booking.agentName}
          onSave={(agentName) => save({ agentName })}
        />
        <EditText
          label="Reference"
          icon={IconHash}
          scope={`${scope}.externalReference`}
          value={booking.externalReference ?? ''}
          onSave={(externalReference) => save({ externalReference: externalReference || null })}
        />
        <Editable editable={open && can('tms.booking.price_override')}>
          <EditMoney
            label="Discount"
            icon={IconPercentage}
            scope={`${scope}.discount`}
            currency={booking.currency}
            value={booking.price.discount}
            onSave={(discount) => save({ discount })}
          />
        </Editable>
        <Editable editable={open && can('tms.booking.manage') && !booking.quotationId}>
          <EditText
            label="Promo code"
            icon={IconTicket}
            scope={`${scope}.promoCode`}
            value={booking.price.promotion?.code ?? ''}
            onSave={(promoCode) => save({ promoCode: promoCode.trim() || null })}
          />
        </Editable>
        <EditText
          label="Notes"
          icon={IconNotes}
          scope={`${scope}.notes`}
          value={booking.notes}
          onSave={(notes) => save({ notes })}
        />
      </Editable>
    </PanelSection>
  );
};
