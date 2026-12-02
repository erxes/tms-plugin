import { useMutation, useQuery } from '@tanstack/react-query';
import { IconCoins, IconPlus } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { Field } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { type Cost, PlanCost, RecordActual } from './CostForms.tsx';
import { orpc } from '~/orpc.ts';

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
    align: 'end',
  },
  { header: 'Planned total', cell: (row) => money(row.plannedTotal, currency), align: 'end' },
  {
    header: 'Actual total',
    cell: (row) => (row.actualTotal === null ? '' : money(row.actualTotal, currency)),
    align: 'end',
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
  const [planning, setPlanning] = useState(false);
  const tour = useQuery(orpc.tours.get.queryOptions({ input: { id: departure.tourId } }));
  const costs = useQuery(orpc.costs.list.queryOptions({ input: { departureId: departure.id } }));
  const currency = tour.data?.currency ?? 'MNT';
  const rows = costs.data ?? [];
  const manage = can('tms.cost.manage') && departure.status !== 'cancelled';
  const recordable = departure.status === 'in_progress' || departure.status === 'completed';

  if (recording) {
    return (
      <PanelSection title={recording.description || t('Actual cost')}>
        <RecordActual cost={recording} onDone={() => setRecording(null)} />
      </PanelSection>
    );
  }

  if (planning && tour.data) {
    return (
      <PanelSection title={t('Plan a cost')}>
        <PlanCost
          departure={departure}
          currency={tour.data.currency}
          onDone={() => setPlanning(false)}
        />
      </PanelSection>
    );
  }

  return (
    <Section
      title={t('Costs')}
      actions={
        manage &&
        tour.data && (
          <Button variant="outline" onClick={() => setPlanning(true)}>
            <IconPlus />
            {t('Plan a cost')}
          </Button>
        )
      }
    >
      <div>
        <Field label="Planned" icon={IconCoins}>
          {money(
            sum(rows, (row) => row.plannedTotal),
            currency,
          )}
        </Field>
        <Field label="Actual so far" icon={IconCoins}>
          {money(
            sum(rows, (row) => row.actualTotal ?? 0),
            currency,
          )}
        </Field>
        <Field label="Expected" icon={IconCoins}>
          {money(
            sum(rows, (row) => row.actualTotal ?? row.plannedTotal),
            currency,
          )}
        </Field>
      </div>
      <ErrorText error={costs.error ?? tour.error} />
      <DataList
        rows={rows}
        pending={costs.isPending}
        rowKey={(row) => row.id}
        columns={
          manage
            ? [...columnsOf(currency), actionsColumn(recordable, setRecording)]
            : columnsOf(currency)
        }
        empty={t('No costs yet')}
      />
    </Section>
  );
};
