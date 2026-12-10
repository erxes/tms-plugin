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
import { type Cost, costKeys, EditPlanned, PlanCost, RecordActual } from './CostForms.tsx';
import { orpc } from '~/orpc.ts';

const CostButtons = ({
  cost,
  recordable,
  onRecord,
  onEdit,
}: {
  cost: Cost;
  recordable: boolean;
  onRecord: () => void;
  onEdit: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const after = useAfterChange(costKeys);
  const approve = useMutation(orpc.costs.approve.mutationOptions(after));
  const remove = useMutation(orpc.costs.remove.mutationOptions(after));

  return (
    <div className="flex flex-wrap gap-1">
      {cost.status === 'planned' && (
        <Button size="sm" variant="outline" onClick={onEdit}>
          {t('Edit planned cost')}
        </Button>
      )}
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
      <ErrorText error={approve.error ?? remove.error} />
    </div>
  );
};

const displayRate = (rate: number) => rate.toFixed(8).replace(/\.?0+$/u, '');

const FxStatus = ({ cost }: { cost: Cost }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <StatusBadge status={cost.status} />
      {cost.fxReviewRequired && (
        <p className="mt-1 text-xs text-destructive-text">{t('FX review required')}</p>
      )}
    </>
  );
};

const COLUMNS: Column<Cost>[] = [
  { header: 'Category', cell: (row) => label(row.category) },
  { header: 'Description', cell: (row) => row.description },
  {
    header: 'Planned',
    cell: (row) => `${row.plannedQuantity} × ${money(row.plannedUnitCost, row.currency)}`,
    align: 'end',
  },
  {
    header: 'Planned FX',
    cell: (row) =>
      row.currency === row.tourCurrency && row.exchangeRate === 1
        ? ''
        : displayRate(row.exchangeRate),
    align: 'end',
  },
  {
    header: 'Planned total',
    cell: (row) => money(row.plannedTotal, row.tourCurrency),
    align: 'end',
  },
  {
    header: 'Actual FX',
    cell: (row) =>
      row.actualExchangeRate === null || row.currency === row.tourCurrency
        ? ''
        : displayRate(row.actualExchangeRate),
    align: 'end',
  },
  {
    header: 'Actual total',
    cell: (row) => (row.actualTotal === null ? '' : money(row.actualTotal, row.tourCurrency)),
    align: 'end',
  },
  {
    header: 'Cost variance',
    cell: (row) => (row.costVariance === null ? '' : money(row.costVariance, row.tourCurrency)),
    align: 'end',
  },
  { header: 'Status', cell: (row) => <FxStatus cost={row} /> },
];

type CostEdit = { type: 'actual' | 'planned'; cost: Cost };

const actionsColumn = (recordable: boolean, edit: (selection: CostEdit) => void): Column<Cost> => ({
  header: 'Actions',
  cell: (row) => (
    <CostButtons
      cost={row}
      recordable={recordable}
      onRecord={() => edit({ type: 'actual', cost: row })}
      onEdit={() => edit({ type: 'planned', cost: row })}
    />
  ),
});

const sum = (rows: Cost[], pick: (row: Cost) => number) =>
  rows.reduce((total, row) => total + pick(row), 0);

const CostSummary = ({ rows, currency }: { rows: Cost[]; currency: string }) => {
  const { t } = useTranslation('tms');

  return (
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
      {rows.some((row) => row.fxReviewRequired) && (
        <p className="text-sm text-destructive-text">
          {t('Some totals use legacy exchange rates that need review.')}
        </p>
      )}
    </div>
  );
};

/** Planned costs before the trip, actual ones during and after it, approved at the end. */
export const Costs = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [edit, setEdit] = useState<CostEdit | null>(null);
  const [planning, setPlanning] = useState(false);
  const tour = useQuery(orpc.tours.get.queryOptions({ input: { id: departure.tourId } }));
  const costs = useQuery(orpc.costs.list.queryOptions({ input: { departureId: departure.id } }));
  const currency = tour.data?.currency ?? 'MNT';
  const rows = costs.data ?? [];
  const manage = can('tms.cost.manage') && departure.status !== 'cancelled';
  const recordable = departure.status === 'in_progress' || departure.status === 'completed';

  if (edit) {
    const CostForm = edit.type === 'actual' ? RecordActual : EditPlanned;

    return (
      <PanelSection
        title={
          edit.cost.description ||
          (edit.type === 'actual' ? t('Actual cost') : t('Edit planned cost'))
        }
      >
        <CostForm cost={edit.cost} onDone={() => setEdit(null)} />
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
      <CostSummary rows={rows} currency={currency} />
      <ErrorText error={costs.error ?? tour.error} />
      <DataList
        rows={rows}
        pending={costs.isPending}
        rowKey={(row) => row.id}
        columns={manage ? [...COLUMNS, actionsColumn(recordable, setEdit)] : COLUMNS}
        empty={t('No costs yet')}
      />
    </Section>
  );
};
