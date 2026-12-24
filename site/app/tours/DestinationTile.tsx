import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Language } from '../languages.ts';
import { Picture } from '../ui/picture.tsx';

/**
 * A destination the catalogue has: its own picture (else one from its newest tour), its words when
 * it has some, and how many tours go there.
 */
export const DestinationTile = ({
  destination,
  language,
}: {
  destination: {
    value: string;
    label: string;
    count: number;
    picture: string | null;
    description: string;
  };
  language: Language;
}) => {
  const { t } = useTranslation();

  return (
    <Link
      to={`/${language}/tours?destination=${encodeURIComponent(destination.value)}`}
      className="group relative flex aspect-4/5 overflow-hidden rounded-2xl bg-sunken sm:aspect-square"
    >
      <Picture
        src={destination.picture}
        alt=""
        className="transition duration-500 group-hover:scale-105"
      />
      <span className="absolute inset-0 bg-linear-to-t from-photo-shade via-photo-shade/30 to-transparent" />
      <span className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 p-4 text-on-photo">
        <span className="font-display text-xl font-semibold">{destination.label}</span>
        {destination.description && (
          <span className="line-clamp-2 text-sm">{destination.description}</span>
        )}
        <span className="text-sm opacity-90">
          {t('{{count}} tours', { count: destination.count })}
        </span>
      </span>
    </Link>
  );
};
