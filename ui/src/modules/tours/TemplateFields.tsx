import { Input, Label, Select, Textarea, oneOf } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useError } from '~/components/Forms.tsx';
import type { Day } from './entries.ts';
import { CONTENT_LANGUAGES, LANGUAGE_NAMES, type Language } from './languages.ts';

const TemplateInput = ({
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
  const [valid, setValid] = useState(false);
  const problem = useError(name);
  const error = valid ? undefined : problem;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label variant="muted" htmlFor={id}>
        {label}
        {required && (
          <span aria-hidden className="text-destructive-text">
            {' *'}
          </span>
        )}
      </Label>
      <Input
        variant="bordered"
        text="sm"
        className="scroll-mt-32"
        id={id}
        name={name}
        defaultValue={initial}
        required={required}
        onChange={(event) => setValid(event.currentTarget.validity.valid)}
        maxLength={200}
        pattern={required ? String.raw`.*\S.*` : undefined}
        placeholder={placeholder}
        aria-invalid={!!error}
        aria-describedby={error ? id + '-error' : undefined}
      />
      {error && (
        <p id={id + '-error'} className="text-xs text-destructive-text">
          {error}
        </p>
      )}
    </div>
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
        <TemplateInput
          label={t('Template name')}
          name="name"
          initial={name}
          placeholder={t('e.g. Terelj weekend')}
          required
        />
      </div>
      <div className="flex flex-col gap-1.5 @xl:w-60">
        <Label variant="muted" htmlFor={id}>
          {t('Content language')}
        </Label>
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
        <TemplateInput
          label={t('Title')}
          name={name('title')}
          initial={day?.title}
          placeholder={t('e.g. Hike to Turtle Rock')}
          required={titled}
        />
        <TemplateInput
          label={t('Location')}
          name={name('location')}
          initial={day?.location}
          placeholder={t('e.g. Terelj National Park')}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label variant="muted" htmlFor={id}>
          {t('Description')}
        </Label>
        <Textarea
          id={id}
          name={name('description')}
          defaultValue={day?.description}
          text="sm"
          rows={4}
          maxLength={5000}
          placeholder={t('What will travellers see and do?')}
        />
      </div>
    </>
  );
};
