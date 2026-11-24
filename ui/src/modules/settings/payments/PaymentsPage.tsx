import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { withSaved } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import { ALL_CHANNELS, ChannelPicker } from '@/settings/ChannelPicker.tsx';
import { PaymentsCard } from './PaymentsCard.tsx';

/**
 * Settings › Payments: the Tours default, or one sales channel's own (`?channel=<id>`), which
 * falls back on the Tours default.
 */
export const PaymentsPage = () => {
  const { t } = useTranslation('tms');
  const { readOnly } = useAccess();
  const [params, setParams] = useSearchParams();
  const picked = params.get('channel');
  const list = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));

  // A channel linked to directly, though past the list's first page.
  const linked = useQuery({
    ...orpc.channels.get.queryOptions({ input: { id: picked ?? '' } }),
    enabled: Boolean(picked),
  });

  if (list.error) return <ErrorText error={list.error} />;

  if (!list.data) return <Skeleton className="h-64 w-full" />;

  const channels = withSaved(list.data.items, [linked.data]).toSorted((a, b) =>
    a.name.localeCompare(b.name),
  );

  const channel = channels.find((item) => item.id === picked);

  return (
    <>
      {channels.length > 0 && (
        <ChannelPicker
          channels={channels}
          value={channel?.id ?? ALL_CHANNELS}
          all={t('All channels (Tours default)')}
          onChange={(id) =>
            setParams(id === ALL_CHANNELS ? {} : { channel: id }, { replace: true })
          }
        />
      )}
      <PaymentsCard
        key={channel?.id ?? ALL_CHANNELS}
        channelId={channel?.id}
        editable={!readOnly}
      />
    </>
  );
};
