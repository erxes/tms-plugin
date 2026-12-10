import type { Tx } from '#/db/client.ts';
import type { CONTENT_LANGUAGES, ItineraryPublication } from '#/db/schema/catalog.ts';
import { languagesOf } from '../translations/rows.ts';
import { dayPicturesOf } from './dayMedia.ts';
import { readDayTranslations } from './dayPublication.ts';
import { localizedDays } from './dayWords.ts';
import { daysOf } from './itineraryReview.ts';
import { wordsIn } from './pictures.ts';

type Language = (typeof CONTENT_LANGUAGES)[number];

interface Version {
  id: string;
  publication: ItineraryPublication | null;
}

const other = (language: Language): Language => (language === 'en' ? 'mn' : 'en');

const imageWords = (
  picture: Awaited<ReturnType<typeof dayPicturesOf>>[number],
  language: Language,
) => {
  const exact = wordsIn(picture, language, language);
  const shown = wordsIn(picture, language, other(language));

  return {
    fileId: picture.fileId,
    dayNumber: picture.dayNumber,
    decorative: picture.decorative,
    caption: shown.caption,
    alt: picture.decorative ? '' : shown.alt,
    fellBack: shown.caption !== exact.caption || (!picture.decorative && shown.alt !== exact.alt),
  };
};

/** Read the same saved programme for preview, catalogue and bookings. */
export const programmeOf = async (
  tx: Tx,
  version: Version | undefined,
  base: Language,
  requested?: string,
  liveLegacy = false,
) => {
  const contentLanguage = version?.publication?.contentLanguage ?? base;
  const language = requested ?? contentLanguage;
  const photoLanguage = language === 'en' || language === 'mn' ? language : contentLanguage;

  if (!version)
    return {
      fallbackLanguage: contentLanguage,
      days: [],
      pictures: [],
      fellBack: false,
    };

  const legacy =
    version.publication?.translations ??
    (liveLegacy && requested && (await languagesOf(tx)).includes(requested)
      ? await readDayTranslations(tx, version.id)
      : []);

  const read = localizedDays(await daysOf(tx, version.id), contentLanguage, language, legacy);

  const pictures = (await dayPicturesOf(tx, version.id)).map((row) =>
    imageWords(row, photoLanguage),
  );

  const photoFallback = pictures.some((picture) => picture.fellBack);

  return {
    fallbackLanguage: !read.fellBack && photoFallback ? other(photoLanguage) : contentLanguage,
    days: read.days,
    pictures,
    fellBack: read.fellBack || photoFallback,
  };
};
