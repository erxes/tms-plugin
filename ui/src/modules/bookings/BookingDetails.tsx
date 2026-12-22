import { IconHash, IconNotes, IconPercentage, IconTicket, IconUserStar } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { text, optional } from '~/lib/form.ts';
import { BookingNotes } from './BookingNotes.tsx';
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
  const live = bookingEditable(booking);
  const open = priceEditable(booking);
  const scope = `${BOOKING}.${booking.id}`;

  const update = useMutation(
    orpc.bookings.update.mutationOptions(
      useAfterChange([orpc.bookings.key(), orpc.departures.key()]),
    ),
  );

  const save = (fields: Omit<Inputs['bookings']['update'], 'id'>) =>
    update.mutate({ id: booking.id, ...fields });

  return (
    <FormGroup title={t('Details')}>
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
    </FormGroup>
  );
};

export const bookingEditable = (booking: BookingDetail) =>
  ['pending', 'on_hold', 'confirmed'].includes(booking.status);

const priceEditable = (booking: BookingDetail) => ['pending', 'on_hold'].includes(booking.status);

export const BookingEdit = ({ booking, done }: { booking: BookingDetail; done: () => void }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const allowPromo = priceEditable(booking) && !booking.quotationId;
  const allowDiscount = priceEditable(booking) && can('tms.booking.price_override');
  const code = booking.price.promotion?.code;

  const update = useMutation(
    orpc.bookings.update.mutationOptions(
      useAfterChange([orpc.bookings.key(), orpc.departures.key()], done),
    ),
  );

  const save = (form: FormData) => {
    const promoCode = optional(form, 'promoCode');

    const discount = allowDiscount
      ? fromAmountInput(text(form, 'discount') || '0', booking.currency)
      : booking.price.discount;

    update.mutate({
      id: booking.id,
      agentName: text(form, 'agentName'),
      externalReference: optional(form, 'externalReference'),
      notes: text(form, 'notes'),
      ...(allowPromo && promoCode !== (code ?? null) && { promoCode }),
      ...(discount !== booking.price.discount && { discount }),
    });
  };

  return (
    <SaveForm
      save={save}
      onCancel={done}
      error={update.error}
      pending={update.isPending}
      lockWhileSaving
    >
      <FormGroup title={t('Booking')}>
        <FormInput
          name="agentName"
          label={t('Agent')}
          icon={IconUserStar}
          defaultValue={booking.agentName}
        />
        <FormInput
          name="externalReference"
          label={t('Reference')}
          icon={IconHash}
          defaultValue={booking.externalReference ?? ''}
        />
        {allowDiscount && (
          <FormInput
            name="discount"
            label={t('Discount')}
            icon={IconPercentage}
            hint={booking.currency}
            type="number"
            step="any"
            min={0}
            defaultValue={toAmountInput(booking.price.discount, booking.currency)}
          />
        )}
      </FormGroup>
      <BookingNotes allowPromo={allowPromo} code={code} notes={booking.notes} />
    </SaveForm>
  );
};
