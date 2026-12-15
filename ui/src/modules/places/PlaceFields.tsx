import { IconX } from '@tabler/icons-react';
import { Button, PanelFormRow } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useError } from '~/components/Forms.tsx';
import { CATEGORIES, DESTINATIONS, type PlaceKind } from './kinds.ts';
import { PlacePicker } from './PlacePicker.tsx';
import { PlaceThumb, usePlaces } from './PlacePicks.tsx';

/** The names picked, each with its picture and a button that takes it off. */
const PlaceChips = ({
  kind,
  places,
  empty,
  disabled,
  onChange,
}: {
  kind: PlaceKind;
  places: string[];
  empty: string;
  disabled: boolean;
  onChange: (places: string[]) => void;
}) => {
  const { t } = useTranslation('tms');
  const { named } = usePlaces(kind);

  if (!places.length) return <p className="text-xs text-muted-foreground">{empty}</p>;

  return (
    <ul className="flex flex-wrap gap-2" aria-label={t(kind.title)}>
      {places.map((place) => {
        const listed = named(place);

        return (
          <li key={place} className="flex items-center gap-1.5 rounded-md border p-1 text-sm">
            {listed ? (
              <PlaceThumb place={listed} decorative />
            ) : (
              <kind.icon className="size-4 text-muted-foreground" aria-hidden />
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
 * The tour's places in order, ticked from the destinations list or added new (the list gets it on
 * save). With `name`, the form sends each place under it.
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

  return (
    <PanelFormRow label={t('Destinations')} icon={DESTINATIONS.icon}>
      <div className="flex min-w-0 flex-col gap-2">
        {name &&
          places.map((place) => <input key={place} type="hidden" name={name} value={place} />)}
        <PlaceChips
          kind={DESTINATIONS}
          places={places}
          empty={t('No destinations yet')}
          disabled={disabled}
          onChange={onChange}
        />
        {!disabled && (
          <PlacePicker
            kind={DESTINATIONS}
            label={t('Pick a destination')}
            picked={places}
            multiple
            onApply={onChange}
          />
        )}
      </div>
    </PanelFormRow>
  );
};

/**
 * The tour's category, picked from the list or added new (the list gets it on save). `onPick`
 * hears a change, which the hidden input does not report.
 */
export const CategoryField = ({
  defaultValue,
  onPick,
}: {
  defaultValue: string;
  onPick?: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [category, setCategory] = useState(defaultValue);

  const pick = (names: string[]) => {
    setCategory(names[0] ?? '');
    onPick?.();
  };

  return (
    <PanelFormRow label={t('Category')} icon={CATEGORIES.icon} error={useError('category')}>
      <div className="flex min-w-0 flex-col gap-2">
        <input type="hidden" name="category" value={category} />
        <PlaceChips
          kind={CATEGORIES}
          places={category ? [category] : []}
          empty={t('No category picked')}
          disabled={false}
          onChange={pick}
        />
        <PlacePicker
          kind={CATEGORIES}
          label={t('Pick a category')}
          picked={category ? [category] : []}
          multiple={false}
          onApply={pick}
        />
      </div>
    </PanelFormRow>
  );
};
