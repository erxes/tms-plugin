import { IconCalendarOff, IconClock, IconListDetails, IconTicket } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, Button, cn, Skeleton, useFormat, useOpenRecord } from 'erxes-ui';
import { useChannel } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
import { ListQueryError } from '~/components/ListQueryError.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { SEAT_FILLS, ShareBar } from '~/components/ShareBar.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { BOOKING, DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Row = Outputs['departures']['list']['items'][number];

/** Where the departure stands: its status, then how full it is. */
const SeatState = ({ row }: { row: Row }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex w-44 shrink-0 flex-col gap-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={row.status} />
        {row.status === 'open' && row.cutoffPassed && (
          <Badge variant="warning">{t('Booking cutoff passed')}</Badge>
        )}
        {row.waitlisted > 0 && (
          <Badge variant="warning">
            {t('{{count}} on the waitlist', { count: row.waitlisted })}
          </Badge>
        )}
      </div>
      <ShareBar
        className="h-1.5"
        total={row.capacity}
        parts={[
          { key: 'sold', value: row.confirmedSeats, fill: SEAT_FILLS.sold },
          { key: 'held', value: row.heldSeats, fill: SEAT_FILLS.held },
        ]}
      />
      <span
        className={cn(
          'text-muted-foreground',
          row.availableSeats === 0 && 'font-medium text-destructive-text',
        )}
      >
        {t('{{free}} of {{capacity}} seats free', {
          free: row.availableSeats,
          capacity: row.capacity,
        })}
      </span>
    </div>
  );
};

const AgendaItem = ({ row }: { row: Row }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { open, openNew } = useOpenRecord();
  const selling = row.status === 'open' && !row.cutoffPassed;

  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border bg-background p-3 transition-colors hover:bg-accent/40 sm:flex-nowrap',
        row.status === 'cancelled' && 'opacity-60',
      )}
    >
      <span className="flex w-20 shrink-0 items-center gap-1.5 text-sm whitespace-nowrap tabular-nums">
        <IconClock className="size-4 shrink-0 text-muted-foreground" />
        {row.departureTime ?? (
          <span className="text-xs text-muted-foreground">{t('Time TBD')}</span>
        )}
      </span>
      <div className="flex min-w-40 flex-1 flex-col items-start sm:min-w-0">
        <span className="max-w-full truncate font-medium">{row.tourName}</span>
        <span className="text-xs text-muted-foreground">
          <RecordLink contentType={DEPARTURE} contentId={row.id}>
            {row.code}
          </RecordLink>
        </span>
      </div>
      <SeatState row={row} />
      <div className="ml-auto flex shrink-0 flex-wrap items-stretch gap-1.5 sm:w-32 sm:flex-col">
        {can('tms.booking.view') && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('Manifest for {{code}}', { code: row.code })}
            onClick={() => open({ contentType: DEPARTURE, contentId: row.id, tab: 'manifest' })}
          >
            <IconListDetails />
            {t('Manifest')}
          </Button>
        )}
        {selling && !row.soldOut && !readOnly && can('tms.booking.manage') && (
          <Button
            variant="outline"
            size="sm"
            aria-label={t('New booking for {{code}}', { code: row.code })}
            onClick={() => openNew(BOOKING, { departureId: row.id })}
          >
            <IconTicket />
            {t('New booking')}
          </Button>
        )}
      </div>
    </li>
  );
};

export const DepartureAgenda = ({
  date,
  next,
}: {
  date: string;
  next?: { day: string; select: () => void };
}) => {
  const { t } = useTranslation('tms');
  const format = useFormat();

  const [channel] = useChannel();

  const query = useInfiniteQuery({
    ...orpc.departures.list.infiniteOptions(
      pagesOf({ startDate: date, channelId: channel ?? undefined }),
    ),
    refetchInterval: 60_000,
  });

  const rows = rowsOf(query.data);

  return (
    <section className="flex min-w-0 flex-1 flex-col gap-3" aria-label={t('Departures')}>
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-3">
        <h2 className="text-lg font-semibold">{format.date(date, 'PPPP')}</h2>
        {!query.isPending && rows.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {t('{{count}} departures', { count: rows.length })}
          </span>
        )}
      </header>
      {query.isPending && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      )}
      {!query.isPending && !query.error && !rows.length && (
        <div className="grid justify-items-center gap-3 rounded-lg border border-dashed p-8 text-center">
          <IconCalendarOff className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t('No departures start on this day.')}</p>
          {next && (
            <Button size="sm" variant="outline" onClick={next.select}>
              {t('Next departure · {{date}}', { date: format.date(next.day) })}
            </Button>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <AgendaItem key={row.id} row={row} />
          ))}
        </ul>
      )}
      <ListQueryError query={query} />
      {!query.error && query.hasNextPage && (
        <Button
          size="sm"
          variant="ghost"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
    </section>
  );
};
