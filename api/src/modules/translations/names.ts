import { z } from 'zod';
import type { NameTranslations as Stored } from '#/db/schema/catalog.ts';
import { Text } from '../shared.ts';

// The words of a record that is only a name and a description: an add-on, a destination, a tour
// category. Its own are in the columns; the other language's are beside them, on the same row.

const NameWords = z.object({
  name: z.string().trim().max(200).optional(),
  description: Text.optional(),
});

export const NameTranslations = z.object({
  mn: NameWords.optional(),
  en: NameWords.optional(),
}) satisfies z.ZodType<Stored>;

interface Named {
  name: string;
  description: string;
  translations: Stored;
}

/** The record as a reader of `language` sees it: each word translated where it is, else its own. */
export const namedIn = <T extends Named>(
  { translations, ...row }: T,
  language: keyof Stored | undefined,
) => {
  const words = language && translations[language];

  return {
    ...row,
    name: words?.name || row.name,
    description: words?.description || row.description,
  };
};
