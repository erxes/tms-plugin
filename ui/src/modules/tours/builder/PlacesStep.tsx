import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PanelFormRow } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText, Section } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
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
        <PanelFormRow
          label={t(CATEGORIES.one)}
          icon={CATEGORIES.icon}
          htmlFor={editable ? id : undefined}
        >
          {editable ? (
            <PlaceCombobox kind={CATEGORIES} id={id} value={category} onChange={onChange} />
          ) : (
            <span className="text-sm">{category || t(CATEGORIES.none)}</span>
          )}
        </PanelFormRow>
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
  const client = useQueryClient();
  const tourKey = orpc.tours.get.queryKey({ input: { id: tour.id } });

  const after = useAfterChange([
    orpc.tours.key(),
    orpc.destinations.key(),
    orpc.tourCategories.key(),
  ]);

  const update = useMutation(
    orpc.tours.update.mutationOptions({
      // A later pick still on its way keeps what the step shows; the last save refreshes it.
      onSuccess: (...args) => {
        if (client.isMutating({ mutationKey: orpc.tours.update.mutationKey() }) === 1) {
          after.onSuccess(...args);
        }
      },
      onError: (error) => {
        after.onError(error);
        void client.invalidateQueries({ queryKey: tourKey });
      },
    }),
  );

  // Shown at once, then saved: each pick sends the whole list.
  const change = (fields: { destinations: string[] } | { category: string }) => {
    void client.cancelQueries({ queryKey: tourKey });
    client.setQueryData(tourKey, (old) => old && { ...old, ...fields });
    update.mutate({ id: tour.id, ...fields });
  };

  const setPlaces = (destinations: string[]) => change({ destinations });
  const setCategory = (category: string) => change({ category });
  const places = tour.destinations;
  const category = tour.category;

  return (
    <div className="flex flex-col gap-8">
      <ErrorText error={update.error} />
      <Section
        title={t('Destinations')}
        actions={
          editable && (
            <>
              <PlaceLibrary kind={DESTINATIONS} picked={places} onChange={setPlaces} />
              <NewPlaceButton
                kind={DESTINATIONS}
                onMade={(name) =>
                  setPlaces([...(client.getQueryData(tourKey)?.destinations ?? places), name])
                }
              />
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
