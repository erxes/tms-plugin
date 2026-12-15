import { IconPhoto } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { fileUrl } from '@/tours/pictures/upload.tsx';
import { CATEGORIES, DESTINATIONS, type Place, type PlaceKind } from './kinds.ts';

// Most a picker offers at once; typing narrows them down.
const SHOWN = 12;

/** A record's picture, small; a blank tile when it has none. Beside its name, it says nothing. */
export const PlaceThumb = ({
  place,
  decorative = false,
}: {
  place: Place;
  decorative?: boolean;
}) => {
  const { t } = useTranslation('tms');

  return place.imageId ? (
    <img
      src={fileUrl(place.imageId)}
      alt={decorative ? '' : t('Picture of {{name}}', { name: place.name })}
      className="size-5 shrink-0 rounded-sm object-cover"
    />
  ) : (
    <span
      aria-hidden
      className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted"
    >
      <IconPhoto className="size-3 text-muted-foreground" />
    </span>
  );
};

/** The organisation's records of one kind, each found by its name in any case. */
const usePlaces = (kind: PlaceKind) => {
  const all = useQuery(kind.api.list.queryOptions({ input: { limit: 200 } })).data?.items ?? [];

  return {
    all,
    named: (name: string) => all.find((place) => place.name.toLowerCase() === name.toLowerCase()),
  };
};

export const useDestinations = () => usePlaces(DESTINATIONS);

export const useCategories = () => usePlaces(CATEGORIES);

/**
 * The switched-on records that match what the member typed and are not taken yet, each a button
 * with its picture that picks it.
 */
export const PlaceChoices = ({
  places,
  typed,
  taken,
  label,
  onPick,
}: {
  places: Place[];
  typed: string;
  taken: (name: string) => boolean;
  label: string;
  onPick: (name: string) => void;
}) => {
  const words = typed.trim().toLowerCase();

  const shown = places
    .filter(
      (place) => place.active && !taken(place.name) && place.name.toLowerCase().includes(words),
    )
    .slice(0, SHOWN);

  if (!shown.length) return null;

  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {shown.map((place) => (
        <li key={place.id}>
          <button
            type="button"
            onClick={() => onPick(place.name)}
            className="flex items-center gap-1.5 rounded-md border py-1 pr-2 pl-1 text-sm hover:bg-accent"
          >
            <PlaceThumb place={place} decorative />
            {place.name}
          </button>
        </li>
      ))}
    </ul>
  );
};
