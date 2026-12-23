import { Skeleton } from 'erxes-ui';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { ALL_CHANNELS, useChannelOptions } from '@/channels/useChannel.ts';
import { PaymentsCard } from './PaymentsCard.tsx';

/**
 * Settings › Payments: the Tours default, or one sales channel's own (`?channel=<id>`), which
 * falls back on the Tours default.
 */
export const PaymentsPage = () => {
  const { readOnly } = useAccess();
  const { channel, loading, error } = useChannelOptions();

  if (error) return <ErrorText error={error} />;

  if (loading) return <Skeleton className="h-64 w-full" />;

  return (
    <PaymentsCard key={channel?.id ?? ALL_CHANNELS} channelId={channel?.id} editable={!readOnly} />
  );
};
