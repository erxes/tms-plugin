import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { CATEGORIES, DESTINATIONS } from '@/places/kinds.ts';
import { NewPlaceButton, PlacePicker } from '@/places/PlacePicker.tsx';
import { PlaceTable } from '@/places/PlaceTable.tsx';

/**
 * Where the tour goes, in order, and its category, kept as its add-ons are: picked from the
 * library or made new in core's panel, each change saved at once.
 */
export const PlacesStep = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const editable = useAccess().can('tms.tour.manage');

  const update = useMutation(
    orpc.tours.update.mutationOptions(
      useAfterChange([orpc.tours.key(), orpc.destinations.key(), orpc.tourCategories.key()]),
    ),
  );

  const setPlaces = (destinations: string[]) => update.mutate({ id: tour.id, destinations });
  const setCategory = (names: string[]) => update.mutate({ id: tour.id, category: names[0] ?? '' });
  const categories = tour.category ? [tour.category] : [];

  return (
    <div className="flex flex-col gap-8">
      <ErrorText error={update.error} />
      <Section
        title={t('Destinations')}
        actions={
          editable && (
            <>
              <PlacePicker
                kind={DESTINATIONS}
                picked={tour.destinations}
                multiple
                onApply={setPlaces}
              />
              <NewPlaceButton
                kind={DESTINATIONS}
                onMade={(name) => setPlaces([...tour.destinations, name])}
              />
            </>
          )
        }
      >
        <PlaceTable
          kind={DESTINATIONS}
          names={tour.destinations}
          empty={t('No destinations yet')}
          onRemove={
            editable
              ? (name) => setPlaces(tour.destinations.filter((one) => one !== name))
              : undefined
          }
        />
      </Section>
      <Section
        title={t('Category')}
        actions={
          editable && (
            <>
              <PlacePicker
                kind={CATEGORIES}
                picked={categories}
                multiple={false}
                onApply={setCategory}
              />
              <NewPlaceButton kind={CATEGORIES} onMade={(name) => setCategory([name])} />
            </>
          )
        }
      >
        <PlaceTable
          kind={CATEGORIES}
          names={categories}
          empty={t('No category picked')}
          onRemove={editable ? () => setCategory([]) : undefined}
        />
      </Section>
    </div>
  );
};
