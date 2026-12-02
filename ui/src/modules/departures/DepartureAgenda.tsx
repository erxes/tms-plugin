import { IconTicket } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Skeleton, useFormat, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ListQueryError } from '~/components/ListQueryError.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { BOOKING, DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Row = Outputs['departures']['list']['items'][number];

const AgendaItem = ({ row }: { row: Row }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { open, openNew } = useOpenRecord();
  const selling = row.status === 'open' && !row.cutoffPassed;

  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b px-1 py-4">
      <span className="w-14 text-sm font-medium tabular-nums">
        {row.departureTime ?? t('Time TBD')}
      </span>
      <div className="min-w-40 flex-1">
        <div className="font-medium">{row.tourName}</div>
        <RecordLink contentType={DEPARTURE} contentId={row.id}>
          {row.code}
        </RecordLink>
      </div>
      <div className="grid gap-1 text-sm">
        <div>
          <StatusBadge status={row.status} />
        </div>
        <span>
          {t('{{free}} of {{capacity}} seats free', {
            free: row.availableSeats,
            capacity: row.capacity,
          })}
        </span>
        {row.status === 'open' && row.cutoffPassed && <span>{t('Booking cutoff passed')}</span>}
        {row.waitlisted > 0 && (
          <span>{t('{{count}} on the waitlist', { count: row.waitlisted })}</span>
        )}
      </div>
      {can('tms.booking.view') && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('Manifest for {{code}}', { code: row.code })}
          onClick={() => open({ contentType: DEPARTURE, contentId: row.id, tab: 'manifest' })}
        >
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

  const query = useInfiniteQuery({
    ...orpc.departures.list.infiniteOptions(pagesOf({ startDate: date })),
    refetchInterval: 60_000,
  });

  const rows = rowsOf(query.data);

  return (
    <section className="min-w-0 flex-1" aria-label={t('Departures')}>
      <h2 className="border-b pb-3 text-lg font-semibold">{format.date(date, 'PPPP')}</h2>
      {query.isPending && (
        <div className="flex flex-col gap-2 py-4">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      )}
      {!query.isPending && !query.error && !rows.length && (
        <div className="grid justify-items-start gap-3 py-4">
          <p className="text-sm text-muted-foreground">{t('No departures start on this day.')}</p>
          {next && (
            <Button size="sm" variant="outline" onClick={next.select}>
              {t('Next departure · {{date}}', { date: format.date(next.day) })}
            </Button>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <ul>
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
