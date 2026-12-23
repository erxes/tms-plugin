import { useQuery } from '@tanstack/react-query';
import { createSerializer, parseAsString, useQueryState } from 'nuqs';
import { withSaved } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

export const CHANNEL_PARAM = 'channel';
export const ALL_CHANNELS = 'all';

const channelHref = createSerializer({ [CHANNEL_PARAM]: parseAsString });

/** A view filter, kept in the address so each tab can show its own channel. */
export const useChannel = () => useQueryState(CHANNEL_PARAM);

export const useChannelLink = () => {
  const [channel] = useChannel();

  return (path: string) => (channel ? channelHref(path, { channel }) : path);
};

/** Resolve a direct link beyond the first page before showing any editable defaults. */
export const useChannelRecord = (picked: string | null) => {
  const list = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));
  const match = list.data?.items.find((item) => item.id === picked);

  const linked = useQuery({
    ...orpc.channels.get.queryOptions({ input: { id: picked ?? '' } }),
    enabled: Boolean(picked && list.data && !match),
  });

  const channel = match ?? (picked ? linked.data : undefined);

  return {
    items: list.data?.items ?? [],
    channel,
    loading: list.isPending || Boolean(picked && !channel && linked.isPending),
    error: list.error ?? (picked && !match ? linked.error : null),
  };
};

export const useChannelOptions = () => {
  const [picked, setChannel] = useChannel();
  const { items, ...record } = useChannelRecord(picked);

  return {
    ...record,
    channels: withSaved(items, [record.channel]),
    picked,
    pick: (id: string) => void setChannel(id === ALL_CHANNELS ? null : id),
  };
};
