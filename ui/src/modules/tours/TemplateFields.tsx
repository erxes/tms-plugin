import { Input, Select, Textarea, oneOf } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useInputError } from '~/components/Forms.tsx';
import { StackedRow } from '~/components/StackedRow.tsx';
import type { Day } from './entries.ts';
import { CONTENT_LANGUAGES, LANGUAGE_NAMES, type Language } from './languages.ts';

/** A short text of an itinerary, its label above it. */
export const WordInput = ({
  label,
  name,
  initial,
  placeholder,
  required = false,
}: {
  label: string;
  name: string;
  initial?: string;
  placeholder: string;
  required?: boolean;
}) => {
  const id = useId();
  const { error, validate } = useInputError(name);

  return (
    <StackedRow label={label} htmlFor={id} required={required} error={error}>
      <Input
        variant="bordered"
        text="sm"
        className="scroll-mt-32"
        id={id}
        name={name}
        defaultValue={initial}
        required={required}
        onChange={validate}
        maxLength={200}
        pattern={required ? String.raw`.*\S.*` : undefined}
        placeholder={placeholder}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
    </StackedRow>
  );
};

export const TemplateFields = ({
  name,
  contentLanguage,
  setLanguage,
}: {
  name?: string;
  contentLanguage: Language;
  setLanguage: (language: Language) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <div className="flex flex-col gap-3 pb-1 @xl:flex-row @xl:gap-5">
      <div className="min-w-0 flex-1">
        <WordInput
          label={t('Template name')}
          name="name"
          initial={name}
          placeholder={t('e.g. Terelj weekend')}
          required
        />
      </div>
      <div className="@xl:w-60">
        <StackedRow label={t('Content language')} htmlFor={id}>
          <Select
            value={contentLanguage}
            onValueChange={(value) => {
              const language = typeof value === 'string' && oneOf(CONTENT_LANGUAGES, value);

              if (language) setLanguage(language);
            }}
          >
            <Select.Trigger id={id} variant="bordered">
              <Select.Value>{t(LANGUAGE_NAMES[contentLanguage])}</Select.Value>
            </Select.Trigger>
            <Select.Content align="start">
              {CONTENT_LANGUAGES.map((language) => (
                <Select.Item key={language} value={language}>
                  {t(LANGUAGE_NAMES[language])}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </StackedRow>
      </div>
    </div>
  );
};

export const TemplateWords = ({
  day,
  name,
  titled,
}: {
  titled: boolean;
  day?: Day;
  name: (key: string) => string;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <>
      <div className="grid min-w-0 gap-4 @3xl:grid-cols-2">
        <WordInput
          label={t('Title')}
          name={name('title')}
          initial={day?.title}
          placeholder={t('e.g. Hike to Turtle Rock')}
          required={titled}
        />
        <WordInput
          label={t('Location')}
          name={name('location')}
          initial={day?.location}
          placeholder={t('e.g. Terelj National Park')}
        />
      </div>
      <StackedRow label={t('Description')} htmlFor={id}>
        <Textarea
          id={id}
          name={name('description')}
          defaultValue={day?.description}
          text="sm"
          rows={4}
          maxLength={5000}
          placeholder={t('What will travellers see and do?')}
        />
      </StackedRow>
    </>
  );
};
