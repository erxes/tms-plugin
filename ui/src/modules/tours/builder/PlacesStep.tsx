import { IconCategory, IconMapPin, IconMountain, IconPlus, IconX } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Label } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Tracked, useBuilder } from './state.tsx';

/** The places picked, each with a button that takes it off. */
const PlaceChips = ({
  places,
  disabled,
  onChange,
}: {
  places: string[];
  disabled: boolean;
  onChange: (places: string[]) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <>
      {places.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t('Destinations')}>
          {places.map((place) => (
            <li key={place} className="flex items-center gap-1 rounded-md border px-2 py-1 text-sm">
              <IconMapPin className="size-3.5 text-muted-foreground" aria-hidden />
              {place}
              {!disabled && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-5"
                  aria-label={t('Remove {{name}}', { name: place })}
                  onClick={() => onChange(places.filter((other) => other !== place))}
                >
                  <IconX />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{t('No destinations yet')}</p>
      )}
    </>
  );
};

/** The tour's places in order: picked from those in use, or typed new, each once. */
const PlacesPicker = ({
  places,
  known,
  disabled,
  onChange,
}: {
  places: string[];
  known: string[];
  disabled: boolean;
  onChange: (places: string[]) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const [draft, setDraft] = useState('');
  const taken = new Set(places.map((place) => place.toLowerCase()));

  const add = () => {
    const place = draft.trim();

    if (place && !taken.has(place.toLowerCase())) onChange([...places, place]);

    setDraft('');
  };

  return (
    <div className="flex flex-col gap-2 px-2">
      <Label htmlFor={id}>{t('Destinations')}</Label>
      <PlaceChips places={places} disabled={disabled} onChange={onChange} />
      {!disabled && (
        <div className="flex gap-2">
          <Input
            id={id}
            list={`${id}-known`}
            value={draft}
            maxLength={200}
            placeholder={t('Pick or type a place')}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                add();
              }
            }}
          />
          <datalist id={`${id}-known`}>
            {known
              .filter((place) => !taken.has(place.toLowerCase()))
              .map((place) => (
                <option key={place} value={place}>
                  {place}
                </option>
              ))}
          </datalist>
          <Button type="button" variant="outline" onClick={add} disabled={!draft.trim()}>
            <IconPlus />
            {t('Add')}
          </Button>
        </div>
      )}
    </div>
  );
};

/** Where the tour goes, in order, and how it is classed: picked from what is in use. */
export const PlacesStep = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { saved, touch, discard } = useBuilder();
  const known = useQuery(orpc.tours.vocabulary.queryOptions({ input: {} }));
  const [places, setPlaces] = useState(tour.destinations);
  // Cancel starts the form over from what is saved.
  const [round, setRound] = useState(0);
  const editable = can('tms.tour.manage');
  const categories = useId();

  const update = useMutation(
    orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()], saved)),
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
          <PlacesPicker
            places={places}
            known={known.data?.destinations ?? []}
            disabled={!editable}
            onChange={(next) => {
              setPlaces(next);
              touch();
            }}
          />
        </FormGroup>
        <FormGroup title={t('Classification')}>
          <FormInput
            label={t('Category')}
            icon={IconCategory}
            name="category"
            list={categories}
            maxLength={200}
            defaultValue={tour.category}
            hint={t('Pick one in use or type a new one')}
          />
          <datalist id={categories}>
            {(known.data?.categories ?? []).map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </datalist>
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
