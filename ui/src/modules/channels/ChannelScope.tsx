import { IconShare } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Field } from '~/components/Panel.tsx';
import { column } from '~/components/Columns.tsx';
import { ChannelSelect } from './ChannelSelect.tsx';
import { useChannel, useChannelRecord } from './useChannel.ts';

interface Scoped {
  channelId: string | null;
}

const ChannelName = ({ id }: { id: string }) => {
  const { t } = useTranslation('tms');
  const { channel, error } = useChannelRecord(id);

  return channel?.name ?? (error ? t('No such channel') : t('Loading…'));
};

const Scope = ({ channelId }: Scoped) => {
  const { t } = useTranslation('tms');

  return channelId ? <ChannelName id={channelId} /> : t('Every channel');
};

export const channelColumn = <T extends Scoped & { id: string }>() =>
  column<T>('channel', 'Channel', IconShare, (row) => <Scope channelId={row.channelId} />, 185);

export const ChannelRow = ({ channelId }: Scoped) => (
  <Field label="Channel" icon={IconShare}>
    <Scope channelId={channelId} />
  </Field>
);

export const ChannelField = ({ channelId }: { channelId?: string | null }) => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();

  return (
    <ChannelSelect
      label={t('Channel')}
      none={t('Every channel')}
      defaultValue={channelId === undefined ? channel : channelId}
    />
  );
};
