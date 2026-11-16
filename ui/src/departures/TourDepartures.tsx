import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Tour } from '../lib/api.ts';
import { orpc } from '../orpc.ts';
import { DEPARTURE_COLUMNS } from './columns.tsx';
import { DepartureSheet } from './DepartureSheet.tsx';

/** A tour's departures, soonest first, with a button for a new one. */
export const TourDepartures = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const [creating, setCreating] = useState(false);
  const departures = useQuery(orpc.departures.list.queryOptions({ input: { tourId: tour.id } }));

  return (
    <Section
      title={t('Departures')}
      actions={
        can('tms.departure.manage') && (
          <Button onClick={() => setCreating(true)}>
            <IconPlus />
            {t('New departure')}
          </Button>
        )
      }
    >
      <ErrorText error={departures.error} />
      <DataList
        rows={departures.data ?? []}
        rowKey={(row) => row.id}
        columns={DEPARTURE_COLUMNS}
        empty={departures.isPending ? t('Loading…') : t('No departures yet')}
      />
      <DepartureSheet tour={tour} open={creating} onClose={() => setCreating(false)} />
    </Section>
  );
};
