import { IconPhotoPlus, IconTrash } from '@tabler/icons-react';
import { Button, ColorPicker, Form, Input, Textarea } from 'erxes-ui';
import { type FieldPathByValue, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { labelIn } from '@/tours/languages.ts';
import { fileUrl, PickFiles, useUploads } from '@/tours/pictures/upload.tsx';
import type { Draft } from './draft.ts';

type TextPath = FieldPathByValue<Draft, string>;

/** One line of text, or several with `rows`: a name, an address, a link. */
export const LineField = ({
  name,
  label,
  hint,
  type = 'text',
  maxLength,
  rows,
  placeholder,
}: {
  name: TextPath;
  label: string;
  hint?: string;
  type?: 'text' | 'email' | 'tel' | 'url';
  maxLength: number;
  rows?: number;
  placeholder?: string;
}) => {
  const { control } = useFormContext<Draft>();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <Form.Control>
            {rows ? (
              <Textarea {...field} rows={rows} maxLength={maxLength} placeholder={placeholder} />
            ) : (
              <Input {...field} type={type} maxLength={maxLength} placeholder={placeholder} />
            )}
          </Form.Control>
          {hint && <Form.Description>{hint}</Form.Description>}
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

type WordsPath =
  | 'headline'
  | 'intro'
  | 'about'
  | 'footer'
  | 'seoTitle'
  | 'seoDescription'
  | 'address';

/**
 * Words in each language the website offers, side by side. An empty one shows the default
 * language's words on the website.
 */
export const WordsField = ({
  name,
  label,
  hint,
  maxLength,
  rows,
}: {
  name: WordsPath;
  label: string;
  hint?: string;
  maxLength: number;
  rows?: number;
}) => {
  const { t } = useTranslation('tms');
  const languages = useWatch<Draft, 'languages'>({ name: 'languages' });
  const fallback = useWatch<Draft, 'defaultLanguage'>({ name: 'defaultLanguage' });

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">{label}</legend>
      <div className="grid gap-3 md:grid-cols-2">
        {languages.map((language) => (
          <LineField
            key={language}
            name={`${name}.${language}`}
            label={languages.length > 1 ? labelIn(label, language) : label}
            maxLength={maxLength}
            rows={rows}
            placeholder={
              language === fallback ? undefined : t('Empty: shows the default language’s words')
            }
          />
        ))}
      </div>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </fieldset>
  );
};

/** A colour as #rrggbb, picked from a swatch or typed. */
export const ColourField = ({
  name,
  label,
  hint,
}: {
  name: 'colours.primary' | 'colours.accent';
  label: string;
  hint: string;
}) => {
  const { control } = useFormContext<Draft>();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <div className="flex items-center gap-2">
            <div className="w-16 shrink-0">
              <ColorPicker
                value={field.value}
                disabled={field.disabled}
                aria-label={label}
                onValueChange={(value) => field.onChange(value.toLowerCase())}
              />
            </div>
            <Form.Control>
              <Input
                {...field}
                className="w-32"
                maxLength={7}
                pattern="#[0-9a-fA-F]{6}"
                spellCheck={false}
              />
            </Form.Control>
          </div>
          <Form.Description>{hint}</Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

/** A picture from core's file storage: uploaded here, shown small, taken off. */
export const PictureField = ({
  name,
  label,
  hint,
  wide,
}: {
  name: 'logoFileId' | 'faviconFileId' | 'heroFileId';
  label: string;
  hint: string;
  wide?: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Draft>();
  const { send, sending } = useUploads();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <div className="flex flex-wrap items-center gap-3">
            {field.value ? (
              <img
                src={fileUrl(field.value)}
                alt={label}
                className={
                  wide
                    ? 'h-24 w-40 rounded-md border object-cover'
                    : 'size-16 rounded-md border bg-muted object-contain p-1'
                }
              />
            ) : (
              <span className="flex h-16 items-center rounded-md border border-dashed px-3 text-xs text-muted-foreground">
                {t('None yet')}
              </span>
            )}
            <PickFiles
              label={field.value ? t('Replace') : t('Upload')}
              icon={IconPhotoPlus}
              disabled={Boolean(field.disabled) || sending}
              onFiles={(files) => send(files, (fileId) => field.onChange(fileId))}
            />
            {field.value && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={field.disabled}
                onClick={() => field.onChange(null)}
              >
                <IconTrash />
                {t('Remove')}
              </Button>
            )}
          </div>
          <Form.Description>{hint}</Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};
