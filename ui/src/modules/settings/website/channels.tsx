import { IconShare } from '@tabler/icons-react';
import { useChannelOptions } from '@/channels/useChannel.ts';
import { buttonVariants, Empty, Skeleton } from 'erxes-ui';
import type { ReactNode } from 'react';
import { ChannelPicker } from '@/settings/ChannelPicker.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Channel } from '~/lib/api.ts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

const NoChannels = () => {
  const { t } = useTranslation('tms');

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconShare />
        </Empty.Media>
        <Empty.Title>{t('No sales channels yet')}</Empty.Title>
        <Empty.Description>
          {t(
            'website-no-channel',
            'A website calls the API as one of your sales channels. Make one first.',
          )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Link to="/tms/channels" className={buttonVariants()}>
          {t('Open Channels')}
        </Link>
      </Empty.Content>
    </Empty>
  );
};

/** A site belongs to one channel. Never start editing a different site implicitly. */
export const WebChannel = ({ children }: { children: (channel: Channel) => ReactNode }) => {
  const { t } = useTranslation('tms');
  const { error, loading, channel, channels, pick } = useChannelOptions();

  if (error) return <ErrorText error={error} />;

  if (loading) return <Skeleton className="h-64 w-full" />;

  if (!channels.length) return <NoChannels />;

  if (channel) {
    return (
      <>
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <IconShare className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="break-words">{channel.name}</span>
        </p>
        {children(channel)}
      </>
    );
  }

  return (
    <Empty>
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconShare />
        </Empty.Media>
        <Empty.Title>{t('Choose a sales channel')}</Empty.Title>
        <Empty.Description>
          {t('Each channel has its own website and API settings.')}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <div className="w-full text-left">
          <ChannelPicker channels={channels} onChange={pick} />
        </div>
      </Empty.Content>
    </Empty>
  );
};
