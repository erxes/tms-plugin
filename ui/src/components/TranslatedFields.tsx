import { IconLanguage, IconNotes, IconTag } from '@tabler/icons-react';
import { PanelFormRow } from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CONTENT_LANGUAGES,
  type Language,
  labelIn,
  LANGUAGE_NAMES,
  otherLanguage,
} from '@/tours/languages.ts';
import type { Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { FormGroup, FormInput, FormTextarea, useErrors } from './Forms.tsx';
import { LanguageSelect } from './LanguageSelect.tsx';
import { Field } from './Panel.tsx';

/** A record that is a name and a description: an add-on, a destination, a tour category. */
type Named = Pick<Outputs['addons']['get'], 'name' | 'description' | 'translations'>;

/** What `TranslatedFields` sends: the words of each language that has any. */
export const translationsOf = (form: FormData): Named['translations'] =>
  Object.fromEntries(
    CONTENT_LANGUAGES.flatMap((language) => {
      const name = text(form, `name-${language}`);
      const description = text(form, `description-${language}`);

      return name || description ? [[language, { name, description }]] : [];
    }),
  );

/** The language the record's own words are in: not the one it is translated into. */
const baseOf = (item: Named | undefined, own: Language) => {
  const translated = CONTENT_LANGUAGES.filter((language) => item?.translations[language]);
  const [only] = translated;

  return only && translated.length === 1 ? otherLanguage(only) : own;
};

const missingOf = (item: Named, language: Language) => {
  const words = item.translations[language];

  return words
    ? Number(!words.name) + Number(Boolean(item.description && !words.description))
    : null;
};

/**
 * A record's own fields (`children`), and its name and description in the other language, one at a
 * time by the language picked above them. Both stay in the form, so one save sends them.
 */
export const TranslatedFields = ({
  item,
  own,
  children,
}: {
  item?: Named;
  /** The language the record is written in when nothing says otherwise. */
  own: Language;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const errors = useErrors();
  const base = baseOf(item, own);
  const other = otherLanguage(base);
  const words = item?.translations[other];
  const [picked, setPicked] = useState({ translating: false, errors });
  const refused = picked.errors !== errors && Object.keys(errors).length > 0;
  // A refused save shows the record's own fields: only they can be wrong.
  const translating = picked.translating && !refused;

  const original = (value: string | undefined) =>
    value ? `${t(LANGUAGE_NAMES[base])} · ${value}` : undefined;

  return (
    <>
      <div className="pt-2">
        <PanelFormRow label={t('Language')} icon={IconLanguage} htmlFor={id}>
          <LanguageSelect
            id={id}
            base={base}
            value={translating ? other : base}
            missing={item ? missingOf(item, other) : null}
            onPick={(language) => setPicked({ translating: language === other, errors })}
          />
        </PanelFormRow>
      </div>
      <div hidden={translating}>{children}</div>
      <div hidden={!translating}>
        <FormGroup title={t('Translation')}>
          <FormInput
            label={labelIn(t('Name'), other)}
            icon={IconTag}
            name={`name-${other}`}
            maxLength={200}
            defaultValue={words?.name}
            hint={original(item?.name)}
          />
          <FormTextarea
            label={labelIn(t('Description'), other)}
            icon={IconNotes}
            name={`description-${other}`}
            rows={3}
            maxLength={5000}
            defaultValue={words?.description}
            hint={original(item?.description)}
          />
          <p className="text-xs text-muted-foreground">
            {t('An empty field shows the original text on the website.')}
          </p>
        </FormGroup>
      </div>
    </>
  );
};

/** The translated name and description on the record's panel. */
export const TranslatedDetails = ({ item }: { item: Named }) => {
  const { t } = useTranslation('tms');

  const translated = CONTENT_LANGUAGES.flatMap((language) => {
    const words = item.translations[language];

    return words ? [{ language, ...words }] : [];
  });

  if (!translated.length) return null;

  return (
    <FormGroup title={t('Translation')}>
      {translated.map(({ language, name, description }) => (
        <div key={language} className="flex flex-col gap-3">
          <Field label={labelIn(t('Name'), language)} icon={IconTag}>
            {name}
          </Field>
          <Field label={labelIn(t('Description'), language)} icon={IconNotes}>
            {description}
          </Field>
        </div>
      ))}
    </FormGroup>
  );
};
