import { IconShare } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { buttonVariants, Empty, Label, Select, Skeleton } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { withSaved } from '~/lib/options.ts';
import type { Channel } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { AddressCard } from './AddressCard.tsx';
import { ApiCard } from './ApiCard.tsx';
import { PortalCard } from './PortalCard.tsx';

/** Channels whose websites call the API come first. */
const WEB_KINDS: readonly string[] = ['website', 'api'];

const byWebFirst = (a: Channel, b: Channel) =>
  Number(WEB_KINDS.includes(b.kind)) - Number(WEB_KINDS.includes(a.kind)) ||
  a.name.localeCompare(b.name);

const ChannelPicker = ({
  channels,
  value,
  onChange,
}: {
  channels: Channel[];
  value: string;
  onChange: (id: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <div className="flex flex-col gap-1.5 sm:max-w-sm">
      <Label htmlFor={id}>{t('Channel')}</Label>
      <Select
        value={value}
        onValueChange={(next) => {
          if (typeof next === 'string') onChange(next);
        }}
      >
        <Select.Trigger id={id}>
          <Select.Value>
            {(current: unknown) => channels.find((channel) => channel.id === current)?.name ?? ''}
          </Select.Value>
        </Select.Trigger>
        <Select.Content align="start">
          {channels.map((channel) => (
            <Select.Item key={channel.id} value={channel.id}>
              {channel.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </div>
  );
};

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

/**
 * Settings › Website API, for one sales channel at a time (`?channel=<id>`): whether its website
 * may call and what it may do, its portal, and the address and token to call with.
 */
export const WebsiteApi = () => {
  const { readOnly } = useAccess();
  const [params, setParams] = useSearchParams();
  const picked = params.get('channel');
  const list = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  // A channel linked from its panel, though past the list's first page.
  const linked = useQuery({
    ...orpc.channels.get.queryOptions({ input: { id: picked ?? '' } }),
    enabled: Boolean(picked),
  });

  if (list.error) return <ErrorText error={list.error} />;

  if (!list.data) return <Skeleton className="h-64 w-full" />;

  const channels = withSaved(list.data.items, [linked.data]).toSorted(byWebFirst);

  if (!channels.length) return <NoChannels />;

  const channel = channels.find((item) => item.id === picked) ?? channels[0];

  if (!channel) return <NoChannels />;

  const editable = !readOnly;

  return (
    <>
      <ChannelPicker
        channels={channels}
        value={channel.id}
        onChange={(id) => setParams({ channel: id }, { replace: true })}
      />
      <ApiCard key={`api-${channel.id}`} channel={channel} editable={editable} />
      <PortalCard key={`portal-${channel.id}`} channel={channel} editable={editable} />
      {channel.portalId && <AddressCard />}
    </>
  );
};
