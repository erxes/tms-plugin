import { useTranslation } from 'react-i18next';
import type { Tms } from '../../server/tms.ts';
import { Itinerary } from '../tours/Itinerary.tsx';
import { LANGUAGE_NAMES, type Language } from '../languages.ts';

type Programme = Awaited<ReturnType<Tms['bookings']['itinerary']>>;

/** Both booking surfaces use this version and resolve every photo through their own proof. */
export const BookingProgramme = ({
  programme,
  access,
  number,
  language,
}: {
  programme: Programme;
  access: 'guest' | 'account';
  number: string;
  language: Language;
}) => {
  const { t } = useTranslation();

  if (!programme.itinerary.length) return null;

  const root = `/${language}/private/itinerary-images/${access}/${encodeURIComponent(number)}`;

  const photos = (programme.dayPictures ?? []).map(({ fileId, ...picture }) => ({
    ...picture,
    url: `${root}/${encodeURIComponent(fileId)}`,
  }));

  return (
    <section aria-labelledby="days-heading" className="flex min-w-0 flex-col gap-3">
      <h2 id="days-heading" className="font-display text-xl font-semibold">
        {t('Day by day')}
      </h2>
      <p className="text-sm text-muted">{t('The trip as you booked it.')}</p>
      {programme.itineraryFallback && programme.itineraryLanguage && (
        <p className="text-sm text-muted">
          {t('Some day information is shown in {{language}}.', {
            language: LANGUAGE_NAMES[programme.itineraryLanguage],
          })}
        </p>
      )}
      <Itinerary days={programme.itinerary} photos={photos} />
    </section>
  );
};
