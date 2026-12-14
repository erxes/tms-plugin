import { IconFile, IconTrash, IconUpload } from '@tabler/icons-react';
import { Button, Spinner } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { answerList, answerText, type Field } from './model.ts';

const ACCEPT = 'application/pdf,image/png,image/jpeg,image/gif,image/webp';

export interface Files {
  upload: (file: File) => Promise<string | null>;
  nameOf: (key: string) => string;
  uploading: boolean;
}

const uploadEach = async (files: Files, list: File[], done: string[] = []): Promise<string[]> => {
  const [first, ...rest] = list;

  if (!first) return done;

  const key = await files.upload(first);

  return uploadEach(files, rest, key ? [...done, key] : done);
};

const FileRow = ({
  name,
  disabled,
  onRemove,
}: {
  name: string;
  disabled: boolean;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <li className="flex min-w-0 items-center gap-2 rounded-md border px-2 py-1 text-sm">
      <IconFile aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={disabled}
        aria-label={t('Remove {{name}}', { name })}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </li>
  );
};

export const Attachment = ({
  id,
  field,
  value,
  files,
  onChange,
  describedBy,
  invalid,
}: {
  id: string;
  field: Field;
  value: unknown;
  files: Files;
  onChange: (value: unknown) => void;
  describedBy: string;
  invalid?: boolean;
}) => {
  const { t } = useTranslation('tms');
  const input = useRef<HTMLInputElement>(null);
  const many = field.kind === 'file_list';
  const keys = many ? answerList(value) : [answerText(value)].filter(Boolean);

  const pick = async (picked: FileList | null) => {
    const chosen = [...(picked ?? [])];

    if (input.current) input.current.value = '';

    const added = await uploadEach(files, many ? chosen : chosen.slice(0, 1));

    if (!added.length) return;

    onChange(many ? [...keys, ...added] : added[0]);
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {keys.length > 0 && (
        <ul className="flex flex-col gap-1">
          {keys.map((key) => (
            <FileRow
              key={key}
              name={files.nameOf(key)}
              disabled={files.uploading}
              onRemove={() => onChange(many ? keys.filter((item) => item !== key) : '')}
            />
          ))}
        </ul>
      )}
      <input
        ref={input}
        id={id}
        type="file"
        className="sr-only"
        accept={ACCEPT}
        multiple={many}
        aria-label={field.label}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        onChange={(event) => void pick(event.currentTarget.files)}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={files.uploading}
        onClick={() => input.current?.click()}
      >
        {files.uploading ? <Spinner size="sm" /> : <IconUpload />}
        {keys.length && !many ? t('Replace file') : t('Upload file')}
      </Button>
      <p className="text-xs text-muted-foreground">{t('PDF or image, up to 5 MB')}</p>
    </div>
  );
};
