import { Checkbox, Form, Select } from 'erxes-ui';
import { useId } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LANGUAGE_NAMES, type Language } from '@/tours/languages.ts';
import type { Draft } from './draft.ts';

interface Option {
  id: string;
  name: string;
}

/**
 * Some of `options`, up to `most`, kept in the order they were picked: the order the home page
 * shows them in. A picked one no longer offered stays listed, so it can be taken off.
 */
export const PickList = ({
  name,
  label,
  hint,
  empty,
  options,
  most,
  gone: goneNames = [],
}: {
  name: 'featuredTourIds' | 'destinations';
  label: string;
  hint: string;
  empty: string;
  options: Option[];
  most: number;
  /** Names of picks no longer offered, which the API knows (featured tours off sale). */
  gone?: Option[];
}) => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Draft>();
  const id = useId();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => {
        const gone = field.value
          .filter((value) => !options.some((option) => option.id === value))
          .map((value) => ({
            id: value,
            name: t('{{name}} (no longer on sale)', {
              name:
                goneNames.find((option) => option.id === value)?.name ??
                (name === 'destinations' ? value : t('A removed tour')),
            }),
          }));

        const toggle = (value: string, on: boolean) =>
          field.onChange(
            on ? [...field.value, value] : field.value.filter((picked) => picked !== value),
          );

        return (
          <Form.Item>
            <fieldset className="flex flex-col gap-2" aria-describedby={`${id}-hint`}>
              <legend className="mb-1 text-sm font-medium">{label}</legend>
              {options.length + gone.length === 0 && (
                <p className="text-sm text-muted-foreground">{empty}</p>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {[...options, ...gone].map((option) => {
                  const at = field.value.indexOf(option.id);

                  return (
                    <label
                      key={option.id}
                      className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      <Checkbox
                        checked={at >= 0}
                        disabled={Boolean(field.disabled) || (at < 0 && field.value.length >= most)}
                        onCheckedChange={(on) => toggle(option.id, on)}
                      />
                      <span className="min-w-0 flex-1 truncate">{option.name}</span>
                      {at >= 0 && (
                        <span className="text-xs text-muted-foreground">
                          {t('#{{place}}', { place: at + 1 })}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <p id={`${id}-hint`} className="text-sm text-muted-foreground">
              {hint} {t('{{count}} of {{most}} picked.', { count: field.value.length, most })}
            </p>
            <Form.Message />
          </Form.Item>
        );
      }}
    />
  );
};

const SITE_LANGUAGES: Language[] = ['mn', 'en'];

/** The language a bare address opens in, and whose words fill an empty field. */
const DefaultLanguageField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Draft>();
  const offered = useWatch({ control, name: 'languages' });
  const id = useId();

  return (
    <Form.Field
      control={control}
      name="defaultLanguage"
      render={({ field }) => (
        <Form.Item>
          <Form.Label htmlFor={id}>{t('Default language')}</Form.Label>
          <Select
            value={field.value}
            disabled={field.disabled}
            onValueChange={(value) => {
              if (value === 'mn' || value === 'en') field.onChange(value);
            }}
          >
            <Select.Trigger id={id}>
              <Select.Value>
                {(value: unknown) =>
                  value === 'mn' || value === 'en' ? t(LANGUAGE_NAMES[value]) : ''
                }
              </Select.Value>
            </Select.Trigger>
            <Select.Content align="start">
              {offered.map((language) => (
                <Select.Item key={language} value={language}>
                  {t(LANGUAGE_NAMES[language])}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Form.Description>
            {t('The website opens in it, and an empty field shows its words.')}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

/** The languages the website offers, at least one, and the one a bare address opens in. */
export const LanguagesField = () => {
  const { t } = useTranslation('tms');
  const { control, getValues, setValue } = useFormContext<Draft>();

  // Taking off the default language makes the one left the default.
  const toggle = (language: Language, on: boolean) => {
    const current = getValues('languages');

    const next = on
      ? SITE_LANGUAGES.filter((one) => one === language || current.includes(one))
      : current.filter((one) => one !== language);

    const [first] = next;

    setValue('languages', next, { shouldDirty: true });

    if (first && !next.includes(getValues('defaultLanguage'))) {
      setValue('defaultLanguage', first, { shouldDirty: true });
    }
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Form.Field
        control={control}
        name="languages"
        render={({ field }) => (
          <Form.Item>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t('Languages')}</legend>
              {SITE_LANGUAGES.map((language) => {
                const on = field.value.includes(language);

                return (
                  <label key={language} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={on}
                      // The last language stays: a website speaks at least one.
                      disabled={Boolean(field.disabled) || (on && field.value.length === 1)}
                      onCheckedChange={(checked) => toggle(language, checked)}
                    />
                    {t(LANGUAGE_NAMES[language])}
                  </label>
                );
              })}
            </fieldset>
            <Form.Message />
          </Form.Item>
        )}
      />
      <DefaultLanguageField />
    </div>
  );
};
