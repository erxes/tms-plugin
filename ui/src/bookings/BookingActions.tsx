import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, DropdownMenu, toast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FormInput,
  FormSelect,
  FormSheet,
  FormTextarea,
  ReasonSheet,
  SaveForm,
} from '../components/Forms.tsx';
import { useAccess } from '../lib/access.tsx';
import type { BookingDetail } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { day, isoDay, money, toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

type Sheet = 'edit' | 'move' | 'cancel' | null;

const keys = [orpc.bookings.key(), orpc.departures.key()];

const EditSheet = ({
  booking,
  open,
  onClose,
}: {
  booking: BookingDetail;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const update = useMutation(orpc.bookings.update.mutationOptions(useAfterChange(keys, onClose)));
  const minor = (form: FormData, name: string) => toMinor(text(form, name), booking.currency);

  const save = (form: FormData) =>
    update.mutate({
      id: booking.id,
      contactName: text(form, 'contactName'),
      contactPhone: text(form, 'contactPhone'),
      contactEmail: text(form, 'contactEmail') || undefined,
      agentName: text(form, 'agentName'),
      externalReference: text(form, 'externalReference') || null,
      discount: minor(form, 'discount'),
      depositAmount: minor(form, 'depositAmount'),
      notes: text(form, 'notes'),
    });

  return (
    <FormSheet open={open} onClose={onClose} title={booking.number}>
      <SaveForm save={save} error={update.error} pending={update.isPending}>
        <FormInput
          label={t('Contact name')}
          name="contactName"
          required
          defaultValue={booking.contactName}
        />
        <FormInput
          label={t('Phone')}
          name="contactPhone"
          type="tel"
          defaultValue={booking.contactPhone}
        />
        <FormInput
          label={t('Email')}
          name="contactEmail"
          type="email"
          defaultValue={booking.contactEmail}
        />
        <FormInput label={t('Agent')} name="agentName" defaultValue={booking.agentName} />
        <FormInput
          label={t('External reference')}
          name="externalReference"
          defaultValue={booking.externalReference ?? ''}
        />
        <FormInput
          label={t('Discount ({{currency}})', { currency: booking.currency })}
          name="discount"
          type="number"
          step="any"
          min={0}
          defaultValue={toMajor(booking.price.discount, booking.currency)}
        />
        <FormInput
          label={t('Deposit ({{currency}})', { currency: booking.currency })}
          name="depositAmount"
          type="number"
          step="any"
          min={0}
          defaultValue={toMajor(booking.depositAmount, booking.currency)}
        />
        <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={booking.notes} />
      </SaveForm>
    </FormSheet>
  );
};

const MoveSheet = ({
  booking,
  open,
  onClose,
}: {
  booking: BookingDetail;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');

  const move = useMutation(
    orpc.bookings.changeDeparture.mutationOptions(useAfterChange(keys, onClose)),
  );

  const departures = useQuery({
    ...orpc.departures.list.queryOptions({
      input: { tourId: booking.tourId, status: 'open', from: isoDay(0) },
    }),
    enabled: open,
  });

  const rows = (departures.data ?? []).filter((row) => row.id !== booking.departureId);

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      title={t('Move {{number}}', { number: booking.number })}
    >
      <SaveForm
        save={(form) => move.mutate({ id: booking.id, departureId: text(form, 'departureId') })}
        error={move.error}
        pending={move.isPending}
        submit={t('Move')}
      >
        <p className="text-sm text-muted-foreground">
          {t('The price is quoted again for the new departure.')}
        </p>
        <FormSelect
          label={t('Departure')}
          name="departureId"
          required
          options={rows.map((row) => row.id)}
          names={Object.fromEntries(
            rows.map((row) => [
              row.id,
              `${row.code} · ${day(row.startDate)} · ${t('{{seats}} free', { seats: row.availableSeats })}`,
            ]),
          )}
        />
      </SaveForm>
    </FormSheet>
  );
};

const Reinstate = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');

  const reinstate = useMutation(orpc.bookings.reinstate.mutationOptions(useAfterChange(keys)));

  return (
    <Button
      variant="outline"
      disabled={reinstate.isPending}
      onClick={() => reinstate.mutate({ id: booking.id })}
    >
      {t('Reinstate')}
    </Button>
  );
};

export const BookingActions = ({ booking }: { booking: BookingDetail }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [sheet, setSheet] = useState<Sheet>(null);
  const close = () => setSheet(null);
  const after = useAfterChange(keys, close);
  const confirm = useMutation(orpc.bookings.confirm.mutationOptions(after));

  const cancel = useMutation(
    orpc.bookings.cancel.mutationOptions({
      ...after,
      onSuccess: (cancelled) => {
        after.onSuccess();

        if (cancelled.refundDue > 0)
          toast({
            title: t('Refund due: {{amount}}', {
              amount: money(cancelled.refundDue, cancelled.currency),
            }),
          });
      },
    }),
  );

  const open =
    booking.status === 'pending' || booking.status === 'on_hold' || booking.status === 'confirmed';

  if (booking.status === 'cancelled' && can('tms.booking.cancel')) {
    return <Reinstate booking={booking} />;
  }

  if (!open) return null;

  const manage = can('tms.booking.manage');
  const cancellable = can('tms.booking.cancel');

  return (
    <>
      {booking.status !== 'confirmed' && can('tms.booking.confirm') && (
        <Button disabled={confirm.isPending} onClick={() => confirm.mutate({ id: booking.id })}>
          {t('Confirm')}
        </Button>
      )}
      {(manage || cancellable) && (
        <DropdownMenu>
          <DropdownMenu.Trigger render={<Button variant="outline" />}>
            {t('More')}
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end">
            {manage && (
              <DropdownMenu.Item onClick={() => setSheet('edit')}>{t('Edit')}</DropdownMenu.Item>
            )}
            {manage && (
              <DropdownMenu.Item onClick={() => setSheet('move')}>
                {t('Move to another departure')}
              </DropdownMenu.Item>
            )}
            {cancellable && (
              <DropdownMenu.Item variant="destructive" onClick={() => setSheet('cancel')}>
                {t('Cancel booking')}
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu>
      )}
      <EditSheet booking={booking} open={sheet === 'edit'} onClose={close} />
      <MoveSheet booking={booking} open={sheet === 'move'} onClose={close} />
      <ReasonSheet
        open={sheet === 'cancel'}
        onClose={close}
        title={t('Cancel {{number}}', { number: booking.number })}
        submit={t('Cancel booking')}
        mutation={cancel}
        onSubmit={(reason) => cancel.mutate({ id: booking.id, reason })}
      />
    </>
  );
};
