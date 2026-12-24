import { useTourPlaces } from '@/tours/useTourPlaces.ts';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { CATEGORIES, DESTINATIONS } from '@/places/kinds.ts';
import { NewPlaceButton, PlaceCombobox, PlaceLibrary } from '@/places/PlacePicker.tsx';
import { PlaceTable } from '@/places/PlaceTable.tsx';

/** The tour's one category, picked as core picks a product's, or made new in the panel. */
const CategorySection = ({
  category,
  editable,
  onChange,
}: {
  category: string;
  editable: boolean;
  onChange: (category: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <Section
      title={t('Category')}
      actions={editable && <NewPlaceButton kind={CATEGORIES} onMade={onChange} />}
    >
      <div className="max-w-xl">
        {editable ? (
          <>
            <span id={`${id}-label`} className="sr-only">
              {t(CATEGORIES.one)}
            </span>
            <PlaceCombobox
              kind={CATEGORIES}
              id={id}
              labelledBy={`${id}-label ${id}`}
              value={category}
              onChange={onChange}
            />
          </>
        ) : (
          <span className="text-sm">{category || t(CATEGORIES.none)}</span>
        )}
      </div>
    </Section>
  );
};

/**
 * Where the tour goes, in order, and its category: picked in core's picker from the library or
 * made new in core's panel, as the add-ons are, each change saved at once.
 */
export const PlacesStep = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const editable = useAccess().can('tms.tour.manage');
  const { setPlaces, setCategory, addPlace, error } = useTourPlaces(tour);
  const places = tour.destinations;
  const category = tour.category;

  return (
    <div className="flex flex-col gap-8">
      <ErrorText error={error} />
      <Section
        title={t('Destinations')}
        actions={
          editable && (
            <>
              <PlaceLibrary kind={DESTINATIONS} picked={places} onChange={setPlaces} />
              <NewPlaceButton kind={DESTINATIONS} onMade={addPlace} />
            </>
          )
        }
      >
        <PlaceTable
          kind={DESTINATIONS}
          names={places}
          empty={t('No destinations yet')}
          onRemove={
            editable ? (name) => setPlaces(places.filter((one) => one !== name)) : undefined
          }
        />
      </Section>
      <CategorySection category={category} editable={editable} onChange={setCategory} />
    </div>
  );
};
