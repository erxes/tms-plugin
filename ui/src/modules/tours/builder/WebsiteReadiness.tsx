import { IconCircleCheck, IconCircleDashed } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Channel, Tour } from '~/lib/api.ts';
import { tourPath } from '~/lib/recordNavigation.ts';
import { CHANNEL, detailPath } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useChannel, useChannelLink } from '@/channels/useChannel.ts';
import { ChannelPicker } from '@/settings/ChannelPicker.tsx';

const LINK = 'text-primary-text underline underline-offset-2';

/** One thing online booking needs: ticked, or what to do about it. */
const Need = ({ met, children }: { met: boolean; children: ReactNode }) => (
  <div className="flex items-start gap-2">
    {met ? (
      <IconCircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success-text" />
    ) : (
      <IconCircleDashed aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    )}
    <div className="flex min-w-0 flex-col gap-1">{children}</div>
  </div>
);

/** Whether customers can book a date on the channel's website, or what stands in the way. */
const useDepartures = (tour: Tour, channel: Channel, listed: boolean) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const fixedPrice = tour.pricingMode !== 'on_request';
  const published = tour.status === 'published';
  const live = listed && channel.active && Boolean(channel.portalId);

  const dates = useQuery({
    ...orpc.departures.list.queryOptions({
      input: { tourId: tour.id, websiteChannelId: channel.id, status: 'open', limit: 200 },
    }),
    enabled: published && live && fixedPrice,
  });

  if (!published) return t('Publish the tour before dates can be booked on the website.');

  if (!live) return t('An active website listing is needed before customers can book a date.');

  if (!fixedPrice) return t('Price on request. Customers arrange the booking with the company.');

  if (dates.isPending) return t('Checking website departure availability…');

  if (!dates.data) return <ErrorText error={dates.error} />;

  if (!dates.data.websiteBooking) {
    return (
      <>
        {t('Online booking is turned off for this channel.')}{' '}
        {can('tms.channel.manage') && (
          <Link
            to={`/tms/settings/website?channel=${encodeURIComponent(channel.id)}`}
            className={LINK}
          >
            {t('Website API settings')}
          </Link>
        )}
      </>
    );
  }

  if (dates.data.items.some((date) => (date.websiteSeats ?? 0) > 0)) return null;

  if (dates.data.nextCursor)
    return t('No website seats on the dates checked. Review the remaining departures.');

  return tour.scheduling === 'on_request'
    ? t('Dates on request. Customers arrange a date with the company.')
    : t(
        'No open departure with seats on this channel. Check the dates, capacity, listing allocation and cutoffs.',
      );
};

const DepartureState = ({
  tour,
  channel,
  listed,
}: {
  tour: Tour;
  channel: Channel;
  listed: boolean;
}) => {
  const { t } = useTranslation('tms');
  const link = useChannelLink();
  const problem = useDepartures(tour, channel, listed);

  return (
    <Need met={problem === null}>
      <div aria-live="polite">
        {problem ?? t('An open departure has seats on this website channel.')}
      </div>
      <Link to={link(`${tourPath(tour.id)}?tab=departures`)} className={LINK}>
        {t('Open tour departures')}
      </Link>
    </Need>
  );
};

const ListingState = ({ channel, listed }: { channel: Channel; listed: boolean }) => {
  const { t } = useTranslation('tms');

  return (
    <Need met={listed && channel.active && Boolean(channel.portalId)}>
      <p>
        {listed
          ? t('Published listing on this channel.')
          : t('Publish a listing for this tour or one of its departures on this channel.')}
      </p>
      {!channel.active && <p>{t('This channel is inactive.')}</p>}
      {!channel.portalId && <p>{t('Connect a portal to this channel to use it on a website.')}</p>}
      <Link to={`${detailPath(CHANNEL)(channel.id)}?tab=listings`} className={LINK}>
        {t('Open channel listings')}
      </Link>
    </Need>
  );
};

/** Channel and departure controls are separate from publishing the tour's content. */
export const WebsiteReadiness = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const [currentChannel] = useChannel();
  const [picked, pick] = useState<string>();
  const channels = useQuery(orpc.channels.list.queryOptions({ input: { limit: 200 } }));
  const listings = useQuery(orpc.listings.list.queryOptions({ input: { tourId: tour.id } }));

  const options = (channels.data?.items ?? []).filter(
    (channel) => channel.kind === 'website' || channel.portalId,
  );

  const listedChannels = new Set(
    (listings.data ?? []).filter((row) => row.published).map((row) => row.channelId),
  );

  const channel =
    options.find((option) => option.id === (picked ?? currentChannel)) ??
    options.find((option) => option.active && option.portalId && listedChannels.has(option.id)) ??
    options.find((option) => option.active && option.portalId) ??
    options[0];

  const listed = Boolean(channel && listedChannels.has(channel.id));

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border p-4 text-sm"
      aria-label={t('Website booking readiness')}
    >
      <h3 className="font-semibold">{t('Website booking readiness')}</h3>
      <ErrorText error={channels.error ?? listings.error} />
      {(channels.isPending || listings.isPending) && (
        <output>{t('Checking website channels…')}</output>
      )}
      {channels.isSuccess && listings.isSuccess && (
        <>
          {channel ? (
            <>
              {options.length > 1 && (
                <ChannelPicker channels={options} value={channel.id} onChange={pick} />
              )}
              <ListingState channel={channel} listed={listed} />
              <DepartureState tour={tour} channel={channel} listed={listed} />
            </>
          ) : (
            <>
              <p>{t('Choose or set up a website channel before listing this tour.')}</p>
              <Link to="/tms/channels" className={LINK}>
                {t('Manage channels')}
              </Link>
            </>
          )}
          <p className="text-xs text-muted-foreground">
            {t(
              'The public catalogue can take about 20 seconds to reflect changes. Checkout checks live availability.',
            )}
          </p>
        </>
      )}
    </section>
  );
};
