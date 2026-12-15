import { PanelFormRow } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useError } from '~/components/Forms.tsx';
import { CATEGORIES, DESTINATIONS } from './kinds.ts';
import { PlaceCombobox, PlacesCombobox } from './PlacePicker.tsx';

/** A form's destinations, in order, ticked from the library; the form sends each under `name`. */
export const DestinationsPicker = ({
  places,
  name,
  onChange,
}: {
  places: string[];
  name: string;
  onChange: (places: string[]) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <PanelFormRow label={t('Destinations')} icon={DESTINATIONS.icon} htmlFor={id}>
      {places.map((place) => (
        <input key={place} type="hidden" name={name} value={place} />
      ))}
      <PlacesCombobox kind={DESTINATIONS} id={id} value={places} onChange={onChange} />
    </PanelFormRow>
  );
};

/** A form's category, picked from the library; the form sends it as `category`. */
export const CategoryField = ({ defaultValue }: { defaultValue: string }) => {
  const { t } = useTranslation('tms');
  const [category, setCategory] = useState(defaultValue);
  const id = useId();

  return (
    <PanelFormRow
      label={t('Category')}
      icon={CATEGORIES.icon}
      htmlFor={id}
      error={useError('category')}
    >
      <input type="hidden" name="category" value={category} />
      <PlaceCombobox kind={CATEGORIES} id={id} value={category} onChange={setCategory} />
    </PanelFormRow>
  );
};
