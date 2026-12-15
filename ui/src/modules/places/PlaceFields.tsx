import { IconCategory, IconMapPin, IconPlus, IconX } from '@tabler/icons-react';
import { Button, Input, PanelFormRow } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useError } from '~/components/Forms.tsx';
import { PlaceChoices, PlaceThumb, useCategories, useDestinations } from './PlacePicks.tsx';

/** The places picked, each with its picture and a button that takes it off. */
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
  const { named } = useDestinations();

  if (!places.length) {
    return <p className="text-xs text-muted-foreground">{t('No destinations yet')}</p>;
  }

  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('Destinations')}>
      {places.map((place) => {
        const listed = named(place);

        return (
          <li key={place} className="flex items-center gap-1 rounded-md border p-1 text-sm">
            {listed ? (
              <PlaceThumb place={listed} decorative />
            ) : (
              <IconMapPin className="size-3.5 text-muted-foreground" aria-hidden />
            )}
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
        );
      })}
    </ul>
  );
};

/**
 * The tour's places in order: picked from the destinations list, or typed new (the list gets it
 * on save), each once. With `name`, the form sends each place under it.
 */
export const DestinationsPicker = ({
  places,
  disabled = false,
  name,
  onChange,
}: {
  places: string[];
  disabled?: boolean;
  name?: string;
  onChange: (places: string[]) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const { all } = useDestinations();
  const [draft, setDraft] = useState('');
  const taken = (place: string) => places.some((one) => one.toLowerCase() === place.toLowerCase());

  const add = (place: string) => {
    if (place.trim() && !taken(place.trim())) onChange([...places, place.trim()]);

    setDraft('');
  };

  return (
    <PanelFormRow label={t('Destinations')} icon={IconMapPin} htmlFor={id}>
      <div className="flex min-w-0 flex-col gap-2">
        {name &&
          places.map((place) => <input key={place} type="hidden" name={name} value={place} />)}
        <PlaceChips places={places} disabled={disabled} onChange={onChange} />
        {!disabled && (
          <>
            <div className="flex gap-2">
              <Input
                id={id}
                variant="bordered"
                text="sm"
                value={draft}
                maxLength={200}
                placeholder={t('Pick or type a place')}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    add(draft);
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => add(draft)}
                disabled={!draft.trim()}
              >
                <IconPlus />
                {t('Add')}
              </Button>
            </div>
            <PlaceChoices
              places={all}
              typed={draft}
              taken={taken}
              label={t('Pick a destination')}
              onPick={add}
            />
          </>
        )}
      </div>
    </PanelFormRow>
  );
};

/**
 * The tour's category: picked from the list, or typed new (the list gets it on save). `onPick`
 * hears a pick, which no input event reports.
 */
export const CategoryField = ({
  defaultValue,
  onPick,
}: {
  defaultValue: string;
  onPick?: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { all, named } = useCategories();
  const [category, setCategory] = useState(defaultValue);
  const id = useId();

  return (
    <PanelFormRow
      label={t('Category')}
      icon={IconCategory}
      htmlFor={id}
      hint={t('Pick one in use or type a new one')}
      error={useError('category')}
    >
      <div className="flex min-w-0 flex-col gap-2">
        <Input
          id={id}
          variant="bordered"
          text="sm"
          name="category"
          maxLength={200}
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        />
        <PlaceChoices
          places={all}
          // One already picked from the list leaves the others on offer.
          typed={named(category) ? '' : category}
          taken={(name) => name.toLowerCase() === category.trim().toLowerCase()}
          label={t('Pick a category')}
          onPick={(name) => {
            setCategory(name);
            onPick?.();
          }}
        />
      </div>
    </PanelFormRow>
  );
};
