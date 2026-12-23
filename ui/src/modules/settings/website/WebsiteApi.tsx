import { useAccess } from '~/lib/access.tsx';
import { WebChannel } from './channels.tsx';
import { AddressCard } from './AddressCard.tsx';
import { ApiCard } from './ApiCard.tsx';
import { PortalCard } from './PortalCard.tsx';

/**
 * Settings › Website API, for one sales channel at a time (`?channel=<id>`): whether its website
 * may call and what it may do, its portal, and the address and token to call with.
 */
export const WebsiteApi = () => {
  const { readOnly } = useAccess();

  return (
    <WebChannel>
      {(channel) => (
        <>
          <ApiCard key={`api-${channel.id}`} channel={channel} editable={!readOnly} />
          <PortalCard key={`portal-${channel.id}`} channel={channel} editable={!readOnly} />
          {channel.portalId && <AddressCard />}
        </>
      )}
    </WebChannel>
  );
};
