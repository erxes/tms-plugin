import { IconMountain } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { CategoryField, DestinationsPicker } from '@/places/PlaceFields.tsx';
import { Tracked, useBuilder } from './state.tsx';

/** Where the tour goes, in order, and how it is classed: picked from the lists, or typed new. */
export const PlacesStep = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { saved, touch, discard } = useBuilder();
  const [places, setPlaces] = useState(tour.destinations);
  // Cancel starts the form over from what is saved.
  const [round, setRound] = useState(0);
  const editable = can('tms.tour.manage');

  const update = useMutation(
    orpc.tours.update.mutationOptions(
      useAfterChange([orpc.tours.key(), orpc.destinations.key(), orpc.tourCategories.key()], saved),
    ),
  );

  return (
    <Tracked key={round}>
      <SaveForm
        save={(form) =>
          update.mutate({
            id: tour.id,
            destinations: places,
            category: text(form, 'category'),
            difficulty: text(form, 'difficulty'),
          })
        }
        error={update.error}
        lockWhileSaving
        pending={update.isPending}
        readOnly={!editable}
        submit={t('Save destinations')}
        onCancel={() => {
          setPlaces(tour.destinations);
          setRound(round + 1);
          discard();
        }}
      >
        <FormGroup title={t('Destinations')}>
          <DestinationsPicker
            places={places}
            disabled={!editable}
            onChange={(next) => {
              setPlaces(next);
              touch();
            }}
          />
        </FormGroup>
        <FormGroup title={t('Classification')}>
          <CategoryField defaultValue={tour.category} onPick={touch} />
          <FormInput
            label={t('Difficulty')}
            icon={IconMountain}
            name="difficulty"
            maxLength={200}
            defaultValue={tour.difficulty}
          />
        </FormGroup>
      </SaveForm>
    </Tracked>
  );
};
