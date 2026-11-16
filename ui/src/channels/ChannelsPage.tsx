import { IconPlus, IconShare } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { RecordLink } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Channel } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { CHANNEL } from '../lib/records.ts';
import { orpc } from '../orpc.ts';

const COLUMNS: Column<Channel>[] = [
  {
    header: 'Name',
    cell: (row) => (
      <RecordLink contentType={CHANNEL} contentId={row.id}>
        {row.name}
      </RecordLink>
    ),
  },
  { header: 'Kind', cell: (row) => label(row.kind) },
  { header: 'Commission', cell: (row) => `${row.commissionPercent}%` },
  { header: 'Status', cell: (row) => <StatusBadge status={row.active ? 'active' : 'inactive'} /> },
];

export const ChannelsPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();
  const channels = useQuery(orpc.channels.list.queryOptions());

  return (
    <Page
      icon={IconShare}
      crumbs={[{ label: t('Channels') }]}
      actions={
        can('tms.channel.manage') && (
          <Button onClick={() => openNew(CHANNEL)}>
            <IconPlus />
            {t('New channel')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <p className="max-w-2xl text-sm text-muted-foreground">
          {t(
            'channels-intro',
            'Agents, websites and other systems that sell your tours. Each sells only what you list for it.',
          )}
        </p>
        <ErrorText error={channels.error} />
        <DataList
          rows={channels.data ?? []}
          rowKey={(row) => row.id}
          columns={COLUMNS}
          empty={channels.isPending ? t('Loading…') : t('No channels yet')}
        />
      </div>
    </Page>
  );
};
