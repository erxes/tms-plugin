import { useMutation, useQuery } from '@tanstack/react-query';
import { IconCircleCheck, IconCoins, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { Field } from '~/components/Panel.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { type Cost, costKeys, EditPlanned, PlanCost, RecordActual } from './CostForms.tsx';
import { orpc } from '~/orpc.ts';

const CostMenu = ({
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
  const planned = cost.status === 'planned';

  return (
    <RowMenu
      items={[
        { label: t('Edit'), icon: IconPencil, shown: planned, run: onEdit },
        {
          label: t('Record actual'),
          icon: IconCoins,
          shown: recordable && cost.status !== 'approved',
          run: onRecord,
        },
        {
          label: t('Approve'),
          icon: IconCircleCheck,
          shown: cost.status === 'recorded' && can('tms.cost.approve'),
          run: () => approve.mutate({ id: cost.id }),
        },
        {
          label: t('Remove'),
          icon: IconTrash,
          shown: planned,
          run: () => remove.mutate({ id: cost.id }),
          destructive: true,
        },
      ]}
    />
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

const EditCost = ({ edit: { type, cost }, onDone }: { edit: CostEdit; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const CostForm = type === 'actual' ? RecordActual : EditPlanned;

  return (
    <FormSheet
      title={type === 'actual' ? t('Actual cost') : t('Edit planned cost')}
      description={cost.description}
      onClose={onDone}
    >
      <CostForm cost={cost} onDone={onDone} />
    </FormSheet>
  );
};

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
        renderMenu={
          manage
            ? (row) => (
                <CostMenu
                  cost={row}
                  recordable={recordable}
                  onRecord={() => setEdit({ type: 'actual', cost: row })}
                  onEdit={() => setEdit({ type: 'planned', cost: row })}
                />
              )
            : undefined
        }
        columns={COLUMNS}
        empty={t('No costs yet')}
      />
      {edit && <EditCost edit={edit} onDone={() => setEdit(null)} />}
      {planning && tour.data && (
        <FormSheet title={t('Plan a cost')} onClose={() => setPlanning(false)}>
          <PlanCost
            departure={departure}
            currency={tour.data.currency}
            onDone={() => setPlanning(false)}
          />
        </FormSheet>
      )}
    </Section>
  );
};
