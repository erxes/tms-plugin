import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormSheet } from '../components/Forms.tsx';
import { ErrorText, Section, Stat } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure } from '../lib/api.ts';
import { label, money } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { type Cost, PlanCost, RecordActual } from './CostForms.tsx';
import { orpc } from '../orpc.ts';

const CostButtons = ({
  cost,
  recordable,
  onRecord,
}: {
  cost: Cost;
  recordable: boolean;
  onRecord: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const after = useAfterChange([orpc.costs.key()]);
  const approve = useMutation(orpc.costs.approve.mutationOptions(after));
  const remove = useMutation(orpc.costs.remove.mutationOptions(after));

  return (
    <div className="flex gap-1">
      {recordable && cost.status !== 'approved' && (
        <Button size="sm" variant="outline" onClick={onRecord}>
          {t('Record actual')}
        </Button>
      )}
      {cost.status === 'recorded' && can('tms.cost.approve') && (
        <Button
          size="sm"
          variant="outline"
          disabled={approve.isPending}
          onClick={() => approve.mutate({ id: cost.id })}
        >
          {t('Approve')}
        </Button>
      )}
      {cost.status === 'planned' && (
        <Button
          size="sm"
          variant="ghost"
          disabled={remove.isPending}
          onClick={() => remove.mutate({ id: cost.id })}
        >
          {t('Remove')}
        </Button>
      )}
    </div>
  );
};

const columnsOf = (currency: string): Column<Cost>[] => [
  { header: 'Category', cell: (row) => label(row.category) },
  { header: 'Description', cell: (row) => row.description },
  {
    header: 'Planned',
    cell: (row) => `${row.plannedQuantity} × ${money(row.plannedUnitCost, row.currency)}`,
  },
  { header: 'Planned total', cell: (row) => money(row.plannedTotal, currency) },
  {
    header: 'Actual total',
    cell: (row) => (row.actualTotal === null ? '' : money(row.actualTotal, currency)),
  },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

const actionsColumn = (recordable: boolean, onRecord: (row: Cost) => void): Column<Cost> => ({
  header: 'Actions',
  cell: (row) => <CostButtons cost={row} recordable={recordable} onRecord={() => onRecord(row)} />,
});

const sum = (rows: Cost[], pick: (row: Cost) => number) =>
  rows.reduce((total, row) => total + pick(row), 0);

/** Planned costs before the trip, actual ones during and after it, approved at the end. */
export const Costs = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [recording, setRecording] = useState<Cost | null>(null);
  const tour = useQuery(orpc.tours.get.queryOptions({ input: { id: departure.tourId } }));
  const costs = useQuery(orpc.costs.list.queryOptions({ input: { departureId: departure.id } }));
  const currency = tour.data?.currency ?? 'MNT';
  const rows = costs.data ?? [];
  const manage = can('tms.cost.manage') && departure.status !== 'cancelled';
  const recordable = departure.status === 'in_progress' || departure.status === 'completed';

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat
          label={t('Planned')}
          value={money(
            sum(rows, (row) => row.plannedTotal),
            currency,
          )}
        />
        <Stat
          label={t('Actual so far')}
          value={money(
            sum(rows, (row) => row.actualTotal ?? 0),
            currency,
          )}
        />
        <Stat
          label={t('Expected')}
          value={money(
            sum(rows, (row) => row.actualTotal ?? row.plannedTotal),
            currency,
          )}
          hint={t('Actual where recorded, else planned')}
        />
      </div>
      <ErrorText error={costs.error ?? tour.error} />
      <DataList
        rows={rows}
        rowKey={(row) => row.id}
        columns={
          manage
            ? [...columnsOf(currency), actionsColumn(recordable, setRecording)]
            : columnsOf(currency)
        }
        empty={t('No costs yet')}
      />
      {manage && tour.data && (
        <Section title={t('Plan a cost')}>
          <PlanCost departure={departure} currency={tour.data.currency} />
        </Section>
      )}
      <FormSheet
        open={recording !== null}
        onClose={() => setRecording(null)}
        title={recording?.description || t('Actual cost')}
      >
        {recording && <RecordActual cost={recording} onDone={() => setRecording(null)} />}
      </FormSheet>
    </div>
  );
};
