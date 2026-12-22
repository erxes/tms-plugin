import { IconShare } from '@tabler/icons-react';
import { useChannelOptions } from '@/channels/useChannel.ts';
import { buttonVariants, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export const NoChannels = () => {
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
export const useWebChannel = () => {
  const choice = useChannelOptions();

  if (choice.error) return { state: 'failed', error: choice.error } as const;

  if (choice.loading) return { state: 'loading' } as const;

  if (!choice.channels.length) return { state: 'none' } as const;

  if (!choice.channel) return { state: 'choose' } as const;

  return { state: 'ready', channel: choice.channel } as const;
};

export const ChooseChannel = () => {
  const { t } = useTranslation('tms');

  return (
    <Empty>
      <Empty.Header>
        <Empty.Title>
          {t('Choose a sales channel in the sidebar to manage its website.')}
        </Empty.Title>
      </Empty.Header>
    </Empty>
  );
};
