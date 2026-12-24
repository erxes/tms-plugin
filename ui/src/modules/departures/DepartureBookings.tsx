import { IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { BOOKING_COLUMNS } from '@/bookings/columns.tsx';
import { DataList } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { BOOKING } from '~/lib/records.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';

export const DepartureBookings = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();

  const bookings = useInfiniteQuery(
    orpc.bookings.list.infiniteOptions(pagesOf({ departureId: departure.id })),
  );

  return (
    <Section
      title={t('Bookings')}
      actions={
        can('tms.booking.manage') &&
        departure.status === 'open' && (
          <Button onClick={() => openNew(BOOKING, { departureId: departure.id })}>
            <IconPlus />
            {t('New booking')}
          </Button>
        )
      }
    >
      <DataList
        rows={rowsOf(bookings.data)}
        more={bookings}
        rowKey={(row) => row.id}
        renderMenu={(row) => <RecordRowMenu recordType={BOOKING} id={row.id} status={row.status} />}
        columns={BOOKING_COLUMNS}
        pending={bookings.isPending}
        error={bookings.error}
        empty={t('No bookings yet')}
      />
    </Section>
  );
};
