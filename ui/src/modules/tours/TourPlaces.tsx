import { PanelField, PanelFieldTrigger, PopoverScoped, RecordTableInlineCell } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CATEGORIES, DESTINATIONS } from '@/places/kinds.ts';
import { PlaceList } from '@/places/PlacePicker.tsx';
import type { Tour } from '~/lib/api.ts';
import { TOUR } from '~/lib/records.ts';
import { useTourPlaces } from './useTourPlaces.ts';

export const TourPlaces = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);
  const { setPlaces, setCategory } = useTourPlaces(tour);
  const scope = `${TOUR}.${tour.id}`;

  return (
    <>
      <PanelField label={t('Destinations')} icon={DESTINATIONS.icon}>
        <PopoverScoped scope={`${scope}.destinations`}>
          <PanelFieldTrigger>{tour.destinations.join(', ') || t('Empty')}</PanelFieldTrigger>
          <RecordTableInlineCell.Content>
            <PlaceList
              kind={DESTINATIONS}
              multiple
              picked={tour.destinations}
              onChange={setPlaces}
            />
          </RecordTableInlineCell.Content>
        </PopoverScoped>
      </PanelField>
      <PanelField label={t('Category')} icon={CATEGORIES.icon}>
        <PopoverScoped scope={`${scope}.category`} open={open} onOpenChange={setOpen}>
          <PanelFieldTrigger>{tour.category || t('No category')}</PanelFieldTrigger>
          <RecordTableInlineCell.Content>
            <PlaceList
              kind={CATEGORIES}
              multiple={false}
              picked={tour.category ? [tour.category] : []}
              onChange={([name]) => {
                setCategory(name ?? '');
                setOpen(false);
              }}
            />
          </RecordTableInlineCell.Content>
        </PopoverScoped>
      </PanelField>
    </>
  );
};
