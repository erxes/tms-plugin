import { IconBan } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAskReason } from '~/components/ReasonPrompt.tsx';
import { type BulkAction, type BulkCsv, SelectionBar } from '~/components/SelectionBar.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { BookingListed } from '~/lib/api.ts';
import { notifySuccess, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const keys = [orpc.bookings.key(), orpc.departures.key()];

const CSV: BulkCsv<BookingListed> = {
  name: 'bookings',
  header: [
    'Booking',
    'Customer',
    'Tour',
    'Departure',
    'Starts',
    'Channel',
    'Status',
    'Currency',
    'Total',
    'To pay',
  ],
  line: (row) => [
    row.number,
    row.customerName,
    row.tourName,
    row.departureCode,
    row.startDate,
    row.channelName ?? row.channel,
    row.status,
    row.currency,
    toAmountInput(row.totalAmount, row.currency),
    toAmountInput(row.toPay, row.currency),
  ],
};

const useCancel = (): BulkAction<BookingListed> => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());
  const ask = useAskReason(settings.data?.bookingCancelReasons);

  const cancel = useMutation(
    orpc.bookings.cancelMany.mutationOptions(
      useChangeEffects(keys, (cancelled: { refundDue: number }[]) => {
        const due = cancelled.filter((booking) => booking.refundDue > 0).length;

        notifySuccess(
          due ? t('{{count}} bookings have a refund due', { count: due }) : t('Cancelled'),
        );
      }),
    ),
  );

  return {
    label: 'Cancel bookings',
    icon: IconBan,
    destructive: true,
    run: (rows, done) =>
      void ask(t('Cancel {{count}} bookings?', { count: rows.length }), t('Cancel bookings')).then(
        (reason) => cancel.mutate({ ids: rows.map((row) => row.id), reason }, { onSuccess: done }),
      ),
  };
};

/** Export and cancel the ticked bookings. */
export const BookingBulk = ({ rows }: { rows: BookingListed[] }) => {
  const { can } = useAccess();
  const cancel = useCancel();

  return <SelectionBar rows={rows} csv={CSV} actions={can('tms.booking.cancel') ? [cancel] : []} />;
};
