import { IconMap2, IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowLink } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { Tour } from '../lib/api.ts';
import { useAccess } from '../lib/access.tsx';
import { orpc } from '../orpc.ts';
import { TourSheet } from './TourSheet.tsx';

const COLUMNS: Column<Tour>[] = [
  { header: 'Code', cell: (row) => row.code },
  { header: 'Name', cell: (row) => <RowLink to={`/tms/tours/${row.id}`}>{row.name}</RowLink> },
  { header: 'Destination', cell: (row) => row.destination },
  { header: 'Days', cell: (row) => row.durationDays },
  { header: 'Currency', cell: (row) => row.currency },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

/** Every tour product, newest first. */
export const ToursPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  const tours = useInfiniteQuery(
    orpc.tours.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ cursor, search: search || undefined }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = tours.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Page
      icon={IconMap2}
      crumbs={[{ label: t('Tours') }]}
      actions={
        can('tms.tour.manage') && (
          <Button onClick={() => setCreating(true)}>
            <IconPlus />
            {t('New tour')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <Input
          type="search"
          aria-label={t('Search tours')}
          placeholder={t('Search by name or code')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="max-w-sm"
        />
        <ErrorText error={tours.error} />
        <DataList
          rows={rows}
          rowKey={(row) => row.id}
          columns={COLUMNS}
          empty={
            tours.isPending
              ? t('Loading…')
              : search
                ? t('Nothing matches your search')
                : t('No tours yet')
          }
        />
        {tours.hasNextPage && (
          <Button variant="outline" onClick={() => void tours.fetchNextPage()}>
            {t('Load more')}
          </Button>
        )}
      </div>
      <TourSheet open={creating} onClose={() => setCreating(false)} />
    </Page>
  );
};
