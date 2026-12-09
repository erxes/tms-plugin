import { IconShare } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import type { Channel } from '~/lib/api.ts';
import { withSaved } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

/** Channels whose websites call the API come first. */
const WEB_KINDS: readonly string[] = ['website', 'api'];

const byWebFirst = (a: Channel, b: Channel) =>
  Number(WEB_KINDS.includes(b.kind)) - Number(WEB_KINDS.includes(a.kind)) ||
  a.name.localeCompare(b.name);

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

/**
 * The channel a website page is for (`?channel=<id>`), among the organisation's channels: those
 * whose websites call the API first. A channel linked from its panel counts though past the list's
 * first page.
 */
export const useWebChannel = () => {
  const [params, setParams] = useSearchParams();
  const picked = params.get('channel');
  const list = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  const linked = useQuery({
    ...orpc.channels.get.queryOptions({ input: { id: picked ?? '' } }),
    enabled: Boolean(picked),
  });

  if (list.error) return { state: 'failed', error: list.error } as const;

  if (!list.data) return { state: 'loading' } as const;

  const channels = withSaved(list.data.items, [linked.data]).toSorted(byWebFirst);
  const channel = channels.find((item) => item.id === picked) ?? channels[0];

  if (!channel) return { state: 'none' } as const;

  return {
    state: 'ready',
    channels,
    channel,
    pick: (id: string) => setParams({ channel: id }, { replace: true }),
  } as const;
};
