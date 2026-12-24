import { useMutation, useQuery } from '@tanstack/react-query';
import { IconPencil, IconPlus, IconToggleLeft, IconToggleRight } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess, useCanEdit } from '~/lib/access.tsx';
import type { Outputs, Supplier } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import { SUPPLIER_SERVICE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Service = Outputs['suppliers']['get']['services'][number];

const ServiceMenu = ({ service }: { service: Service }) => {
  const { t } = useTranslation('tms');
  const { openRecord } = useRecordNavigation();

  const update = useMutation(
    orpc.suppliers.updateService.mutationOptions(useAfterChange([orpc.suppliers.key()])),
  );

  return (
    <RowMenu
      items={[
        {
          label: t('Edit'),
          icon: IconPencil,
          shown: true,
          run: () => openRecord(SUPPLIER_SERVICE, service.id),
        },
        {
          label: service.active ? t('Turn off') : t('Turn on'),
          icon: service.active ? IconToggleLeft : IconToggleRight,
          shown: true,
          run: () => update.mutate({ id: service.id, active: !service.active }),
        },
      ]}
    />
  );
};

const menuOf = (service: Service) => <ServiceMenu service={service} />;

const COLUMNS: Column<Service>[] = [
  {
    header: 'Service',
    cell: (row) => (
      <RecordLink contentType={SUPPLIER_SERVICE} contentId={row.id}>
        {row.name}
      </RecordLink>
    ),
  },
  { header: 'Category', cell: (row) => label(row.category) },
  {
    header: 'Rate',
    cell: (row) =>
      `${row.unitCost === null ? '•••' : money(row.unitCost, row.currency)} ${label(row.unit).toLowerCase()}`,
  },
  { header: 'Status', cell: (row) => <StatusBadge status={activeState(row)} /> },
];

/** The services a supplier sells, at the rates costs are planned with. */
export const Services = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = useCanEdit('tms.supplier.manage');
  const { openNew } = useOpenRecord();
  const detail = useQuery(orpc.suppliers.get.queryOptions({ input: { id: supplier.id } }));

  return (
    <Section
      title={t('Services')}
      actions={
        manage &&
        can('tms.supplier.contract') && (
          <Button
            variant="outline"
            onClick={() => openNew(SUPPLIER_SERVICE, { supplierId: supplier.id })}
          >
            <IconPlus />
            {t('Add service')}
          </Button>
        )
      }
    >
      <DataList
        rows={detail.data?.services ?? []}
        pending={detail.isPending}
        error={detail.error}
        rowKey={(row) => row.id}
        renderMenu={manage ? menuOf : undefined}
        columns={COLUMNS}
        empty={t('No services yet')}
      />
    </Section>
  );
};
