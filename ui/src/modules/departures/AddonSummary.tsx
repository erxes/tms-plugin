import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import type { Outputs } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

type Row = Outputs['addons']['summary'][number];

const COLUMNS: Column<Row>[] = [
  { header: 'Add-on', cell: (row) => row.name },
  { header: 'Charged', cell: (row) => label(row.unit) },
  { header: 'Day', cell: (row) => row.dayNumber ?? '' },
  { header: 'Bookings', cell: (row) => row.bookings },
  { header: 'Passengers', cell: (row) => row.passengers, align: 'end' },
  { header: 'Quantity', cell: (row) => row.quantity, align: 'end' },
];

/** How many take each add-on on the departure, to book the excursion's vehicles and guides. */
export const AddonSummary = ({ departureId }: { departureId: string }) => {
  const { t } = useTranslation('tms');
  const summary = useQuery(orpc.addons.summary.queryOptions({ input: { departureId } }));

  if (!summary.data?.length) return null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{t('Add-ons')}</h3>
      <DataList
        rows={summary.data}
        rowKey={(row) => row.addonId}
        columns={COLUMNS}
        empty={t('No add-ons')}
      />
    </div>
  );
};
