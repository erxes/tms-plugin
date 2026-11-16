import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Tour } from '../lib/api.ts';
import { DEPARTURE } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { DEPARTURE_COLUMNS } from './columns.tsx';

/** A tour's departures, soonest first, with a button for a new one. */
export const TourDepartures = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();
  const departures = useQuery(orpc.departures.list.queryOptions({ input: { tourId: tour.id } }));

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
      <ErrorText error={departures.error} />
      <DataList
        rows={departures.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={DEPARTURE_COLUMNS}
        empty={departures.isPending ? t('Loading…') : t('No departures yet')}
      />
    </Section>
  );
};
