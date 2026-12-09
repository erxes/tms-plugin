import { Skeleton } from 'erxes-ui';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { ChannelPicker } from '@/settings/ChannelPicker.tsx';
import { NoChannels, useWebChannel } from './channels.tsx';
import { AddressCard } from './AddressCard.tsx';
import { ApiCard } from './ApiCard.tsx';
import { PortalCard } from './PortalCard.tsx';

/**
 * Settings › Website API, for one sales channel at a time (`?channel=<id>`): whether its website
 * may call and what it may do, its portal, and the address and token to call with.
 */
export const WebsiteApi = () => {
  const { readOnly } = useAccess();
  const choice = useWebChannel();

  if (choice.state === 'failed') return <ErrorText error={choice.error} />;

  if (choice.state === 'loading') return <Skeleton className="h-64 w-full" />;

  if (choice.state === 'none') return <NoChannels />;

  const { channels, channel, pick } = choice;

  const editable = !readOnly;

  return (
    <>
      <ChannelPicker channels={channels} value={channel.id} onChange={pick} />
      <ApiCard key={`api-${channel.id}`} channel={channel} editable={editable} />
      <PortalCard key={`portal-${channel.id}`} channel={channel} editable={editable} />
      {channel.portalId && <AddressCard />}
    </>
  );
};
