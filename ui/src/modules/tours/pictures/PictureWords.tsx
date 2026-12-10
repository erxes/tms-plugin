import { Input, Label, Textarea } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { type Language, LANGUAGE_NAMES } from '@/tours/languages.ts';
import type { Picture, Words } from './Pictures.tsx';

const ALT = { mn: 'altMn', en: 'altEn' } as const;
const CAPTION = { mn: 'captionMn', en: 'captionEn' } as const;

/** One language's alt text and caption, saved when the member leaves each field. */
export const LanguageWords = ({
  picture,
  language,
  base,
  onSave,
  staged,
}: {
  picture: Picture;
  language: Language;
  base: Language;
  onSave: (words: Partial<Words>) => void;
  staged?: boolean;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const own = language === base;
  const alt = ALT[language];
  const caption = CAPTION[language];

  const save = (field: keyof Words) => (value: string) => {
    if (value.trim() !== picture[field]) onSave({ [field]: value });
  };

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-xs font-medium">
        {t(LANGUAGE_NAMES[language])}
        {own ? ` · ${t('Base')}` : ''}
      </legend>
      <Label htmlFor={`${id}-alt`}>{t('Alt text')}</Label>
      <Input
        key={staged ? alt : `alt-${picture[alt]}`}
        id={`${id}-alt`}
        maxLength={250}
        {...(staged
          ? {
              value: picture[alt],
              onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                onSave({ [alt]: event.target.value }),
            }
          : {
              defaultValue: picture[alt],
              onBlur: (event: React.FocusEvent<HTMLInputElement>) => save(alt)(event.target.value),
            })}
        placeholder={own ? t('What the picture shows') : picture[ALT[base]]}
      />
      <Label htmlFor={`${id}-caption`}>{staged ? t('Caption and credits') : t('Caption')}</Label>
      {staged ? (
        <Textarea
          id={`${id}-caption`}
          rows={3}
          maxLength={500}
          value={picture[caption]}
          onChange={(event) => onSave({ [caption]: event.target.value })}
        />
      ) : (
        <Input
          key={`caption-${picture[caption]}`}
          id={`${id}-caption`}
          maxLength={500}
          defaultValue={picture[caption]}
          placeholder={own ? undefined : picture[CAPTION[base]]}
          onBlur={(event) => save(caption)(event.target.value)}
        />
      )}
    </fieldset>
  );
};
