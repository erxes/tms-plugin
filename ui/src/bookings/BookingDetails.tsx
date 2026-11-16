import { IconHash, IconNotes, IconPercentage, IconUserStar, IconWallet } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { Field } from '../components/Panel.tsx';
import { useAccess } from '../lib/access.tsx';
import type { BookingDetail } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const EditDetails = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.bookings.update.mutationOptions(
      useAfterChange([orpc.bookings.key(), orpc.departures.key()]),
    ),
  );

  const minor = (form: FormData, name: string) => toMinor(text(form, name), booking.currency);

  const save = (form: FormData) =>
    update.mutate({
      id: booking.id,
      agentName: text(form, 'agentName'),
      externalReference: text(form, 'externalReference') || null,
      discount: minor(form, 'discount'),
      depositAmount: minor(form, 'depositAmount'),
      notes: text(form, 'notes'),
    });

  return (
    <SaveForm save={save} error={update.error} pending={update.isPending}>
      <FormInput
        label={t('Agent')}
        icon={IconUserStar}
        name="agentName"
        defaultValue={booking.agentName}
      />
      <FormInput
        label={t('External reference')}
        icon={IconHash}
        name="externalReference"
        defaultValue={booking.externalReference ?? ''}
      />
      <FormInput
        label={t('Discount ({{currency}})', { currency: booking.currency })}
        icon={IconPercentage}
        name="discount"
        type="number"
        step="any"
        min={0}
        defaultValue={toMajor(booking.price.discount, booking.currency)}
      />
      <FormInput
        label={t('Deposit ({{currency}})', { currency: booking.currency })}
        icon={IconWallet}
        name="depositAmount"
        type="number"
        step="any"
        min={0}
        defaultValue={toMajor(booking.depositAmount, booking.currency)}
      />
      <FormTextarea
        label={t('Notes')}
        icon={IconNotes}
        name="notes"
        rows={3}
        defaultValue={booking.notes}
      />
    </SaveForm>
  );
};

/** Agent, reference, discount, deposit and notes: changed in place by members who manage bookings. */
export const BookingDetails = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const live = ['pending', 'on_hold', 'confirmed'].includes(booking.status);

  return (
    <PanelSection title={t('Details')}>
      {can('tms.booking.manage') && live ? (
        <EditDetails booking={booking} />
      ) : (
        <>
          <Field label="Agent" icon={IconUserStar}>
            {booking.agentName}
          </Field>
          <Field label="External reference" icon={IconHash}>
            {booking.externalReference}
          </Field>
          <Field label="Notes" icon={IconNotes}>
            {booking.notes}
          </Field>
        </>
      )}
    </PanelSection>
  );
};
