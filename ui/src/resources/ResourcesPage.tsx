import { IconPlus, IconUsersGroup } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { RecordLink } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Resource } from '../lib/api.ts';
import { label, money } from '../lib/format.ts';
import { RESOURCE } from '../lib/records.ts';
import { orpc } from '../orpc.ts';

const COLUMNS: Column<Resource>[] = [
  {
    header: 'Name',
    cell: (row) => (
      <RecordLink contentType={RESOURCE} contentId={row.id}>
        {row.name}
      </RecordLink>
    ),
  },
  { header: 'Type', cell: (row) => label(row.type) },
  { header: 'Seats', cell: (row) => row.capacity ?? '' },
  { header: 'Languages', cell: (row) => row.languages.join(', ') },
  { header: 'Skills', cell: (row) => row.skills.join(', ') },
  {
    header: 'Day rate',
    cell: (row) => (row.costRate != null && row.currency ? money(row.costRate, row.currency) : ''),
  },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

/** Guides, drivers, vehicles and equipment that departures are staffed with. */
export const ResourcesPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();
  const [search, setSearch] = useState('');

  const resources = useQuery(
    orpc.resources.list.queryOptions({ input: { search: search || undefined } }),
  );

  return (
    <Page
      icon={IconUsersGroup}
      crumbs={[{ label: t('Resources') }]}
      actions={
        can('tms.resource.manage') && (
          <Button onClick={() => openNew(RESOURCE)}>
            <IconPlus />
            {t('New resource')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <Input
          type="search"
          aria-label={t('Search resources')}
          placeholder={t('Search by name')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="max-w-sm"
        />
        <ErrorText error={resources.error} />
        <DataList
          rows={resources.data ?? []}
          rowKey={(row) => row.id}
          columns={COLUMNS}
          empty={
            resources.isPending
              ? t('Loading…')
              : search
                ? t('Nothing matches your search')
                : t('No resources yet')
          }
        />
      </div>
    </Page>
  );
};
