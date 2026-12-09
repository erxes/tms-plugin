import {
  IconArrowsExchange,
  IconCircleCheck,
  IconKey,
  IconRestore,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DeparturePicker, departureName } from '~/components/RecordPickers.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { ReasonForm } from '~/components/ReasonForm.tsx';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { isoDay, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

import { BookingRecovery } from './BookingRecovery.tsx';

const keys = [orpc.bookings.key(), orpc.departures.key()];

const ACTIONS = ['move', 'cancel', 'recover'] as const;

type Action = (typeof ACTIONS)[number];

export const isAction = (form: string | null): form is Action =>
  ACTIONS.some((action) => action === form);

const MoveForm = ({ booking, onDone }: { booking: BookingDetail; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const move = useMutation(
    orpc.bookings.changeDeparture.mutationOptions(useAfterChange(keys, onDone)),
  );

  return (
    <PanelSection title={t('Move {{number}}', { number: booking.number })}>
      <SaveForm
        save={(form) => move.mutate({ id: booking.id, departureId: text(form, 'departureId') })}
        error={move.error}
        pending={move.isPending}
        submit={t('Move')}
        onCancel={onDone}
      >
        <DeparturePicker
          name="departureId"
          required
          hint={t('The price is quoted again for the new departure.')}
          filter={{ tourId: booking.tourId, status: 'open', from: isoDay(0) }}
          keep={(row) => row.id !== booking.departureId}
          nameOf={(row) =>
            `${departureName(row)} · ${t('{{seats}} free', { seats: row.availableSeats })}`
          }
        />
      </SaveForm>
    </PanelSection>
  );
};

const CancelForm = ({ booking, onDone }: { booking: BookingDetail; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  const cancel = useMutation(
    orpc.bookings.cancel.mutationOptions(
      useAfterChange(keys, (cancelled: { refundDue: number; currency: string }) => {
        onDone();

        if (cancelled.refundDue > 0)
          toast({
            title: t('Refund due: {{amount}}', {
              amount: money(cancelled.refundDue, cancelled.currency),
            }),
          });
      }),
    ),
  );

  return (
    <ReasonForm
      title={t('Cancel {{number}}', { number: booking.number })}
      submit={t('Cancel booking')}
      mutation={cancel}
      reasons={settings.data?.bookingCancelReasons}
      onSubmit={(reason) => cancel.mutate({ id: booking.id, reason })}
      onCancel={onDone}
    />
  );
};

export const BookingForm = ({
  booking,
  action,
  onDone,
}: {
  booking: BookingDetail;
  action: Action;
  onDone: () => void;
}) => {
  if (action === 'recover') return <BookingRecovery booking={booking} onDone={onDone} />;

  return action === 'move' ? (
    <MoveForm booking={booking} onDone={onDone} />
  ) : (
    <CancelForm booking={booking} onDone={onDone} />
  );
};

const useBookingMenu = (booking: BookingDetail): MenuItem[] => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const form = usePanelForm(BOOKING, booking.id);
  const after = useAfterChange(keys);
  const confirm = useMutation(orpc.bookings.confirm.mutationOptions(after));
  const reinstate = useMutation(orpc.bookings.reinstate.mutationOptions(after));
  const live = ['pending', 'on_hold', 'confirmed'].includes(booking.status);
  const input = { id: booking.id };

  return [
    {
      label: t('Confirm'),
      icon: IconCircleCheck,
      primary: true,
      shown: live && booking.status !== 'confirmed' && can('tms.booking.confirm'),
      run: () => confirm.mutate(input),
    },
    {
      label: t('Recover online booking access'),
      icon: IconKey,
      shown:
        Boolean(booking.channelId) &&
        !booking.ownerCustomerId &&
        !readOnly &&
        can('tms.booking.manage'),
      run: () => form.open('recover'),
    },
    {
      label: t('Move to another departure'),
      icon: IconArrowsExchange,
      shown: live && can('tms.booking.manage'),
      run: () => form.open('move'),
    },
    {
      label: t('Reinstate'),
      icon: IconRestore,
      shown: booking.status === 'cancelled' && can('tms.booking.cancel'),
      run: () => reinstate.mutate(input),
    },
    {
      label: t('Cancel booking'),
      icon: IconX,
      shown: live && can('tms.booking.cancel'),
      run: () => form.open('cancel'),
      destructive: true,
    },
  ];
};

const Menu = ({ booking }: { booking: BookingDetail }) => (
  <MoreMenu items={useBookingMenu(booking)} />
);

export const BookingActions = ({ contentId }: TRecordSlotProps) => {
  const booking = useQuery(orpc.bookings.get.queryOptions({ input: { id: contentId } }));

  return booking.data ? <Menu booking={booking.data} /> : null;
};
