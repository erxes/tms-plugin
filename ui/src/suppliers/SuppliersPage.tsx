import { IconBuildingStore, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormSheet } from '../components/Forms.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Supplier } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { ContactName } from '../components/ContactName.tsx';
import { NewSupplierForm, Services, SupplierCompany, SupplierForm } from './SupplierForms.tsx';
import { RowButton } from '../components/Cells.tsx';

const COLUMNS: Column<Supplier>[] = [
  { header: 'Type', cell: (row) => row.type },
  { header: 'Area', cell: (row) => row.serviceArea },
  { header: 'Contact', cell: (row) => [row.contactName, row.phone].filter(Boolean).join(' · ') },
  { header: 'Rating', cell: (row) => (row.rating ? '★'.repeat(row.rating) : '') },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

const NAME: Column<Supplier> = {
  header: 'Name',
  cell: (row) => <ContactName kind="company" id={row.companyId} name={row.name} />,
};

const OpenSupplier = ({ onOpen }: { onOpen: () => void }) => {
  const { t } = useTranslation('tms');

  return <RowButton onClick={onOpen}>{t('Open')}</RowButton>;
};

const openColumn = (open: (row: Supplier) => void): Column<Supplier> => ({
  header: 'Actions',
  cell: (row) => <OpenSupplier onOpen={() => open(row)} />,
});

const Approval = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');

  const setStatus = useMutation(
    orpc.suppliers.setStatus.mutationOptions(useAfterChange([orpc.suppliers.key()])),
  );

  const to = (status: 'approved' | 'inactive') => setStatus.mutate({ id: supplier.id, status });

  return (
    <div className="flex gap-2">
      {supplier.status !== 'approved' && (
        <Button disabled={setStatus.isPending} onClick={() => to('approved')}>
          {t('Approve')}
        </Button>
      )}
      {supplier.status !== 'inactive' && (
        <Button variant="outline" disabled={setStatus.isPending} onClick={() => to('inactive')}>
          {t('Deactivate')}
        </Button>
      )}
    </div>
  );
};

const Details = ({ supplier }: { supplier: Supplier }) => {
  const { t } = useTranslation('tms');

  const rows: [string, string][] = [
    [t('Type'), supplier.type],
    [t('Service area'), supplier.serviceArea],
    [t('Contact'), supplier.contactName],
    [t('Phone'), supplier.phone],
    [t('Email'), supplier.email],
    [t('Currency'), supplier.currency ?? ''],
    [t('Contract'), supplier.contractReference],
    [t('Payment terms'), supplier.paymentTerms],
    [t('Rating'), supplier.rating ? '★'.repeat(supplier.rating) : ''],
    [t('Notes'), supplier.notes],
  ];

  return (
    <dl className="grid grid-cols-3 gap-x-6 gap-y-2 text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="col-span-2 whitespace-pre-wrap">{value}</dd>
          </div>
        ))}
    </dl>
  );
};

const SupplierSheet = ({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <FormSheet open onClose={onClose} title={supplier ? supplier.name : t('New supplier')}>
      {supplier ? (
        <div className="flex flex-col gap-6">
          <SupplierCompany supplier={supplier} />
          {can('tms.supplier.approve') && <Approval supplier={supplier} />}
          {can('tms.supplier.manage') ? (
            <SupplierForm supplier={supplier} />
          ) : (
            <Details supplier={supplier} />
          )}
          <Services supplier={supplier} />
        </div>
      ) : (
        <NewSupplierForm onDone={onClose} />
      )}
    </FormSheet>
  );
};

/** Hotels, transport and other suppliers; only approved ones can be costed. */
export const SuppliersPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Supplier | 'new' | null>(null);

  const suppliers = useQuery(
    orpc.suppliers.list.queryOptions({ input: { search: search || undefined } }),
  );

  const rows = suppliers.data ?? [];

  const shown =
    open === 'new' || open === null ? open : (rows.find((row) => row.id === open.id) ?? open);

  return (
    <Page
      icon={IconBuildingStore}
      crumbs={[{ label: t('Suppliers') }]}
      actions={
        can('tms.supplier.manage') && (
          <Button onClick={() => setOpen('new')}>
            <IconPlus />
            {t('New supplier')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <Input
          type="search"
          aria-label={t('Search suppliers')}
          placeholder={t('Search by name')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="max-w-sm"
        />
        <ErrorText error={suppliers.error} />
        <DataList
          rows={rows}
          rowKey={(row) => row.id}
          columns={[NAME, ...COLUMNS, openColumn(setOpen)]}
          empty={
            suppliers.isPending
              ? t('Loading…')
              : search
                ? t('Nothing matches your search')
                : t('No suppliers yet')
          }
        />
      </div>
      {shown && (
        <SupplierSheet
          key={shown === 'new' ? 'new' : shown.id}
          supplier={shown === 'new' ? undefined : shown}
          onClose={() => setOpen(null)}
        />
      )}
    </Page>
  );
};
