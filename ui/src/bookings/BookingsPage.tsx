import { IconPlus, IconTicket } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataList } from '../components/DataList.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import { label } from '../lib/format.ts';
import { BOOKING_STATUSES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';
import { BOOKING_COLUMNS } from './columns.tsx';
import { NewBookingSheet } from './NewBookingSheet.tsx';

type Status = (typeof BOOKING_STATUSES)[number];

/** Every booking, newest first, by number, contact or status. */
export const BookingsPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status | undefined>();
  const [creating, setCreating] = useState(false);

  const bookings = useInfiniteQuery(
    orpc.bookings.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ cursor, status, search: search || undefined }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <Page
      icon={IconTicket}
      crumbs={[{ label: t('Bookings') }]}
      actions={
        can('tms.booking.manage') && (
          <Button onClick={() => setCreating(true)}>
            <IconPlus />
            {t('New booking')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <Input
          type="search"
          aria-label={t('Search bookings')}
          placeholder={t('Search by number, name, phone or email')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="max-w-sm"
        />
        <div className="flex flex-wrap gap-1">
          {[undefined, ...BOOKING_STATUSES].map((value) => (
            <Button
              key={value ?? 'all'}
              size="sm"
              variant={status === value ? 'secondary' : 'ghost'}
              aria-pressed={status === value}
              onClick={() => setStatus(value)}
            >
              {value ? t(label(value)) : t('All')}
            </Button>
          ))}
        </div>
        <ErrorText error={bookings.error} />
        <DataList
          rows={bookings.data?.pages.flatMap((page) => page.items) ?? []}
          rowKey={(row) => row.id}
          columns={BOOKING_COLUMNS}
          empty={
            bookings.isPending
              ? t('Loading…')
              : search || status
                ? t('No bookings match')
                : t('No bookings yet')
          }
        />
        {bookings.hasNextPage && (
          <Button variant="outline" onClick={() => void bookings.fetchNextPage()}>
            {t('Load more')}
          </Button>
        )}
      </div>
      <NewBookingSheet open={creating} onClose={() => setCreating(false)} />
    </Page>
  );
};
