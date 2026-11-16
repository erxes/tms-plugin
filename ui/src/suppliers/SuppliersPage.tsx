import { IconBuildingStore, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContactName } from '../components/ContactName.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { RecordLink } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Supplier } from '../lib/api.ts';
import { SUPPLIER } from '../lib/records.ts';
import { orpc } from '../orpc.ts';

const COLUMNS: Column<Supplier>[] = [
  {
    header: 'Name',
    cell: (row) => (
      <RecordLink contentType={SUPPLIER} contentId={row.id}>
        {row.name}
      </RecordLink>
    ),
  },
  {
    header: 'Company',
    cell: (row) => <ContactName kind="company" id={row.companyId} name="" />,
  },
  { header: 'Type', cell: (row) => row.type },
  { header: 'Area', cell: (row) => row.serviceArea },
  { header: 'Contact', cell: (row) => [row.contactName, row.phone].filter(Boolean).join(' · ') },
  { header: 'Rating', cell: (row) => (row.rating ? '★'.repeat(row.rating) : '') },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

/** Hotels, transport and other suppliers; only approved ones can be costed. */
export const SuppliersPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();
  const [search, setSearch] = useState('');

  const suppliers = useQuery(
    orpc.suppliers.list.queryOptions({ input: { search: search || undefined } }),
  );

  return (
    <Page
      icon={IconBuildingStore}
      crumbs={[{ label: t('Suppliers') }]}
      actions={
        can('tms.supplier.manage') && (
          <Button onClick={() => openNew(SUPPLIER)}>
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
          rows={suppliers.data ?? []}
          rowKey={(row) => row.id}
          columns={COLUMNS}
          empty={
            suppliers.isPending
              ? t('Loading…')
              : search
                ? t('Nothing matches your search')
                : t('No suppliers yet')
          }
        />
      </div>
    </Page>
  );
};
