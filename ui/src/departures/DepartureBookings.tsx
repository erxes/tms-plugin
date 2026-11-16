import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { BOOKING_COLUMNS } from '../bookings/columns.tsx';
import { DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure } from '../lib/api.ts';
import { BOOKING } from '../lib/records.ts';
import { orpc } from '../orpc.ts';

export const DepartureBookings = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();

  const bookings = useQuery(
    orpc.bookings.list.queryOptions({ input: { departureId: departure.id, limit: 200 } }),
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
      <ErrorText error={bookings.error} />
      <DataList
        rows={bookings.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={BOOKING_COLUMNS}
        empty={bookings.isPending ? t('Loading…') : t('No bookings yet')}
      />
    </Section>
  );
};
