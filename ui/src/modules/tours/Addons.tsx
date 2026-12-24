import { useQuery } from '@tanstack/react-query';
import { IconPlus } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList, usedColumns } from '~/components/DataList.tsx';
import { Section } from '~/components/Page.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { TOUR_ADDON } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { AddFromLibrary } from './AddFromLibrary.tsx';

type Addon = Outputs['addons']['list'][number];

const columnsOf = (currency: string): Column<Addon>[] => [
  {
    header: 'Name',
    cell: (row) => (
      <RecordLink contentType={TOUR_ADDON} contentId={row.id}>
        {row.name}
      </RecordLink>
    ),
  },
  { header: 'Price', cell: (row) => money(row.price, currency), align: 'end' },
  { header: 'Charged', cell: (row) => label(row.unit) },
  { header: 'Day', cell: (row) => row.dayNumber ?? '' },
  { header: 'At most', cell: (row) => row.maxQuantity ?? '' },
  { header: 'On sale', cell: (row) => (row.active ? '✓' : '') },
];

/** Extras a tour sells with its bookings: optional excursions on an itinerary day, transfers, rentals. */
export const Addons = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const manage = useAccess().can('tms.tour.manage');
  const { openNew } = useOpenRecord();
  const addons = useQuery(orpc.addons.list.queryOptions({ input: { tourId: tour.id } }));

  return (
    <Section
      title={t('Add-ons')}
      actions={
        manage && (
          <div className="flex items-center gap-2">
            <AddFromLibrary tour={tour} />
            <Button variant="outline" onClick={() => openNew(TOUR_ADDON, { tourId: tour.id })}>
              <IconPlus />
              {t('New add-on')}
            </Button>
          </div>
        )
      }
    >
      <DataList
        rows={addons.data ?? []}
        rowKey={(row) => row.id}
        renderMenu={(row) => <RecordRowMenu recordType={TOUR_ADDON} id={row.id} />}
        columns={usedColumns(columnsOf(tour.currency), addons.data ?? [])}
        pending={addons.isPending}
        error={addons.error}
        empty={t('No add-ons yet')}
      />
    </Section>
  );
};
