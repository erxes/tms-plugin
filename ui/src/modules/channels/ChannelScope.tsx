import { IconShare } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { column } from '~/components/Columns.tsx';
import { EditChoice } from '~/components/EditFields.tsx';
import { ChannelSelect, channelIdOf, OFFICE, useChannelChoices } from './ChannelSelect.tsx';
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

export const ChannelField = () => {
  const { t } = useTranslation('tms');
  const [channel] = useChannel();

  return <ChannelSelect label={t('Channel')} none={t('Every channel')} defaultValue={channel} />;
};

export const EditChannel = ({
  scope,
  channelId,
  onSave,
}: Scoped & {
  scope: string;
  onSave: (id: string | null) => void;
}) => {
  const { t } = useTranslation('tms');
  const channels = useChannelChoices({ none: t('Every channel'), chosen: channelId });

  return (
    <EditChoice
      label="Channel only"
      icon={IconShare}
      scope={scope + '.channelId'}
      value={channelId ?? OFFICE}
      {...channels}
      onSave={(channel) => onSave(channelIdOf(channel))}
    />
  );
};
