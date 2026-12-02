import { IconBan, IconLock } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAskReason } from '~/components/ReasonPrompt.tsx';
import { type BulkAction, type BulkCsv, SelectionBar } from '~/components/SelectionBar.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const CSV: BulkCsv<Departure> = {
  name: 'departures',
  header: ['Departure', 'Starts', 'Ends', 'Status', 'Capacity', 'Confirmed', 'Held'],
  line: (row) => [
    row.code,
    row.startDate,
    row.endDate,
    row.status,
    row.capacity,
    row.confirmedSeats,
    row.heldSeats,
  ],
};

const keys = [orpc.departures.key(), orpc.bookings.key()];

const useClose = (): BulkAction<Departure> => {
  const close = useMutation(orpc.departures.closeMany.mutationOptions(useAfterChange(keys)));

  return {
    label: 'Close sales',
    icon: IconLock,
    run: (rows, done) => close.mutate({ ids: rows.map((row) => row.id) }, { onSuccess: done }),
  };
};

const useCancel = (): BulkAction<Departure> => {
  const { t } = useTranslation('tms');
  const settings = useQuery(orpc.settings.get.queryOptions());
  const ask = useAskReason(settings.data?.departureCancelReasons);
  const cancel = useMutation(orpc.departures.cancelMany.mutationOptions(useAfterChange(keys)));

  return {
    label: 'Cancel departures',
    icon: IconBan,
    destructive: true,
    run: (rows, done) =>
      void ask(
        t('Cancel {{count}} departures and every live booking on them?', { count: rows.length }),
        t('Cancel departures'),
      ).then((reason) =>
        cancel.mutate({ ids: rows.map((row) => row.id), reason }, { onSuccess: done }),
      ),
  };
};

/** Export, close sales on or cancel the ticked departures. */
export const DepartureBulk = ({ rows }: { rows: Departure[] }) => {
  const { can } = useAccess();
  const close = useClose();
  const cancel = useCancel();

  const actions = [
    ...(can('tms.departure.manage') ? [close] : []),
    ...(can('tms.departure.cancel') ? [cancel] : []),
  ];

  return <SelectionBar rows={rows} csv={CSV} actions={actions} />;
};
