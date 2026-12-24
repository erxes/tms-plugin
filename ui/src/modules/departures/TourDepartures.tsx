import { IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DataList } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { DEPARTURE } from '~/lib/records.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { DEPARTURE_COLUMNS } from './columns.tsx';

/** A tour's departures, soonest first, with a button for a new one. */
export const TourDepartures = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();

  const departures = useInfiniteQuery(
    orpc.departures.list.infiniteOptions(pagesOf({ tourId: tour.id })),
  );

  return (
    <Section
      title={t('Departures')}
      actions={
        can('tms.departure.manage') && (
          <Button onClick={() => openNew(DEPARTURE, { tourId: tour.id })}>
            <IconPlus />
            {t('New departure')}
          </Button>
        )
      }
    >
      {tour.scheduling === 'on_request' && (
        <p className="text-xs text-muted-foreground">
          {t('This tour runs on request: it needs no departures. Add one when a group books it.')}
        </p>
      )}
      <DataList
        rows={rowsOf(departures.data)}
        more={departures}
        rowKey={(row) => row.id}
        renderMenu={(row) => (
          <RecordRowMenu recordType={DEPARTURE} id={row.id} status={row.status} />
        )}
        columns={DEPARTURE_COLUMNS}
        pending={departures.isPending}
        error={departures.error}
        empty={t('No departures yet')}
      />
    </Section>
  );
};
