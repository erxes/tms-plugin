import { IconPlus, IconShare } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowButton } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Channel } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { BOOKING_CHANNELS, oneOf } from '../lib/options.ts';
import { orpc } from '../orpc.ts';
import { ApiKeys } from './ApiKeys.tsx';
import { Listings } from './Listings.tsx';

const COLUMNS: Column<Channel>[] = [
  { header: 'Kind', cell: (row) => label(row.kind) },
  { header: 'Commission', cell: (row) => `${row.commissionPercent}%` },
  { header: 'Status', cell: (row) => <StatusBadge status={row.active ? 'active' : 'inactive'} /> },
];

const nameColumn = (open: (row: Channel) => void): Column<Channel> => ({
  header: 'Name',
  cell: (row) => <RowButton onClick={() => open(row)}>{row.name}</RowButton>,
});

const fieldsOf = (form: FormData) => ({
  name: text(form, 'name'),
  kind: oneOf(BOOKING_CHANNELS, text(form, 'kind')),
  commissionPercent: Number(text(form, 'commissionPercent') || 0),
  notes: text(form, 'notes'),
});

const ChannelForm = ({ channel, onDone }: { channel?: Channel; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.channels.key()], onDone);
  const create = useMutation(orpc.channels.create.mutationOptions(after));
  const update = useMutation(orpc.channels.update.mutationOptions(after));
  const { error, isPending } = channel ? update : create;

  const save = (form: FormData) => {
    if (channel) update.mutate({ id: channel.id, ...fieldsOf(form) });
    else create.mutate(fieldsOf(form));
  };

  return (
    <SaveForm save={save} error={error} pending={isPending}>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <FormInput label={t('Name')} name="name" required defaultValue={channel?.name} />
        </div>
        <FormSelect
          label={t('Kind')}
          name="kind"
          options={BOOKING_CHANNELS}
          defaultValue={channel?.kind ?? 'api'}
        />
        <FormInput
          label={t('Commission %')}
          name="commissionPercent"
          type="number"
          step="0.01"
          min={0}
          max={100}
          defaultValue={channel?.commissionPercent ?? 0}
        />
        <div className="col-span-2">
          <FormTextarea label={t('Notes')} name="notes" rows={2} defaultValue={channel?.notes} />
        </div>
      </div>
    </SaveForm>
  );
};

const Switch = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.channels.update.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          variant={channel.active ? 'outline' : 'default'}
          disabled={update.isPending}
          onClick={() => update.mutate({ id: channel.id, active: !channel.active })}
        >
          {channel.active ? t('Switch off') : t('Switch on')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'channel-off-hint',
          'A channel that is off sells nothing and its API keys stop working.',
        )}
      </p>
    </div>
  );
};

const ChannelSheet = ({ channel, onClose }: { channel?: Channel; onClose: () => void }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.channel.manage');

  return (
    <FormSheet
      open
      wide={Boolean(channel)}
      onClose={onClose}
      title={channel ? channel.name : t('New channel')}
    >
      <div className="flex flex-col gap-6">
        {channel && manage && <Switch channel={channel} />}
        {(manage || !channel) && (
          <ChannelForm channel={channel} onDone={channel ? () => undefined : onClose} />
        )}
        {channel && <Listings channel={channel} />}
        {channel && manage && <ApiKeys channel={channel} />}
      </div>
    </FormSheet>
  );
};

export const ChannelsPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [open, setOpen] = useState<Channel | 'new' | null>(null);
  const channels = useQuery(orpc.channels.list.queryOptions());
  const rows = channels.data ?? [];

  const shown =
    open === 'new' || open === null ? open : (rows.find((row) => row.id === open.id) ?? open);

  return (
    <Page
      icon={IconShare}
      crumbs={[{ label: t('Channels') }]}
      actions={
        can('tms.channel.manage') && (
          <Button onClick={() => setOpen('new')}>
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
          rows={rows}
          rowKey={(row) => row.id}
          columns={[nameColumn(setOpen), ...COLUMNS]}
          empty={channels.isPending ? t('Loading…') : t('No channels yet')}
        />
      </div>
      {shown && (
        <ChannelSheet
          key={shown === 'new' ? 'new' : shown.id}
          channel={shown === 'new' ? undefined : shown}
          onClose={() => setOpen(null)}
        />
      )}
    </Page>
  );
};
