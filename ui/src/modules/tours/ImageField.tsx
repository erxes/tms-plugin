import { CORE_API_PREFIX } from '@erxes/core-contract';
import { useIsMutating, useMutation } from '@tanstack/react-query';
import {
  IconLoader2,
  IconPhotoPlus,
  IconStar,
  IconStarFilled,
  IconTrash,
} from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { type ComponentProps, createContext, useContext, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CardForm, SaveForm } from '~/components/SaveForm.tsx';
import { notifyError, notifySuccess } from '~/lib/mutate.ts';
import { ErrorText } from '~/components/Page.tsx';
import { uploadFile } from '~/lib/uploadFile.ts';

/** All pickers in one form must finish uploading before it can be saved. */
const FormId = createContext('');

export const ImageForm = ({
  pending,
  save,
  inline,
  disableSave = false,
  children,
  ...props
}: ComponentProps<typeof CardForm> & { inline?: boolean; disableSave?: boolean }) => {
  const Layout = inline ? CardForm : SaveForm;
  const id = useId();
  const uploading = useIsMutating({ mutationKey: ['tms', 'uploadImages', id] });
  const busy = disableSave || pending || uploading > 0;

  return (
    <FormId value={id}>
      <Layout
        {...props}
        pending={busy}
        save={(form) => {
          if (!busy) save(form);
        }}
      >
        <fieldset disabled={pending} className="contents">
          {children}
        </fieldset>
      </Layout>
    </FormId>
  );
};

interface ImageFieldProps {
  label: string;
  name: string;
  initial?: string[];
  limit: number;
  disabled?: boolean;
  thumbnail?: boolean;
  hideLabel?: boolean;
  onEdit?: () => void;
}

const TILE = 'relative overflow-hidden rounded-lg border bg-muted';

const ON_HOVER =
  'absolute opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100';

const ImageTile = ({
  id,
  index,
  name,
  label,
  disabled,
  thumbnail,
  cover,
  onMain,
  onRemove,
}: Pick<ImageFieldProps, 'name' | 'label' | 'disabled' | 'thumbnail'> & {
  id: string;
  index: number;
  cover: boolean;
  onMain: () => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('tms');
  const src = `${CORE_API_PREFIX}/files/${encodeURIComponent(id)}/download`;
  const remove = t('Remove image {{n}}', { n: index + 1 });
  const makeMain = t('Use image {{n}} as thumbnail', { n: index + 1 });

  return (
    <div className={`group ${TILE} ${cover ? 'aspect-video' : 'aspect-square'}`}>
      <a href={src} target="_blank" rel="noreferrer" className="block size-full">
        <img
          src={src}
          alt={t('{{label}} {{n}}', { label, n: index + 1 })}
          className="size-full object-cover"
        />
      </a>
      <input type="hidden" name={name} value={id} />
      {thumbnail && index === 0 && (
        <span
          title={t('Thumbnail')}
          className="absolute bottom-1 left-1 inline-flex size-6 items-center justify-center rounded-full bg-background/90 shadow-sm"
        >
          <IconStarFilled aria-hidden className="size-3.5 text-warning" />
          <span className="sr-only">{t('Thumbnail')}</span>
        </span>
      )}
      {!disabled && thumbnail && index > 0 && (
        <div className={`bottom-1.5 left-1.5 ${ON_HOVER}`}>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label={makeMain}
            title={makeMain}
            onClick={onMain}
          >
            <IconStar aria-hidden />
          </Button>
        </div>
      )}
      {!disabled && (
        <div className={`top-1.5 right-1.5 ${ON_HOVER}`}>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label={remove}
            title={remove}
            onClick={onRemove}
          >
            <IconTrash aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
};

/** A dashed tile that opens the file picker, or takes images dropped on it. */
const AddTile = ({
  label,
  cover,
  uploading,
  multiple,
  onFiles,
}: {
  label: string;
  cover: boolean;
  uploading: boolean;
  multiple: boolean;
  onFiles: (files: File[]) => void;
}) => {
  const { t } = useTranslation('tms');
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => picker.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          onFiles(Array.from(event.dataTransfer.files));
        }}
        className={`flex flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-2 text-center text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary disabled:pointer-events-none ${cover ? 'aspect-video' : 'aspect-square'} ${over ? 'border-primary bg-primary/5 text-primary' : ''}`}
      >
        {uploading ? (
          <IconLoader2 aria-hidden className="size-5 animate-spin" />
        ) : (
          <IconPhotoPlus aria-hidden className="size-5" />
        )}
        <span className="font-medium">
          {uploading ? t('Uploading…') : cover ? t('Upload image') : t('Upload images')}
        </span>
        {cover && !uploading && <span>{t('or drop it here')}</span>}
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple={multiple}
        hidden
        aria-label={label}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          onFiles(files);
        }}
      />
    </>
  );
};

const useImageUpload = (
  ids: string[],
  limit: number,
  setIds: (update: (current: string[]) => string[]) => void,
) => {
  const { t } = useTranslation('tms');
  const formId = useContext(FormId);

  return useMutation({
    mutationKey: ['tms', 'uploadImages', formId],
    onError: notifyError,
    onSuccess: () => notifySuccess(t('Upload complete')),
    mutationFn: async (files: File[]) => {
      if (files.some((file) => !file.type.startsWith('image/')))
        throw new Error(t('Choose image files'));

      if (limit > 1 && ids.length + files.length > limit)
        throw new Error(t('Choose up to {{count}} images', { count: limit }));

      const results = await Promise.allSettled(files.map(uploadFile));

      const added = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      );

      if (added.length) setIds((current) => (limit === 1 ? added : [...current, ...added]));

      const failed = files.filter((_, index) => results[index]?.status === 'rejected');

      if (failed.length)
        throw new Error(
          t('Could not upload {{names}}', { names: failed.map((file) => file.name).join(', ') }),
        );
    },
  });
};

/** Only the references change. Other versions and duplicate tours can still use the files. */
export const ImageField = ({
  label,
  name,
  initial = [],
  limit,
  disabled = false,
  thumbnail,
  hideLabel,
  onEdit,
}: ImageFieldProps) => {
  const { t } = useTranslation('tms');
  const [ids, setIds] = useState(initial);

  const upload = useImageUpload(ids, limit, (update) => {
    setIds(update);
    onEdit?.();
  });

  const cover = limit === 1;

  return (
    <fieldset
      aria-label={label}
      className="@container flex min-w-0 flex-col gap-2"
      disabled={disabled || upload.isPending}
    >
      <legend className="sr-only">{label}</legend>
      {!hideLabel && (
        <div
          aria-hidden
          className="flex items-center justify-between gap-2 text-xs font-medium text-accent-foreground"
        >
          {label}
          {!cover && !disabled && (
            <span className="font-normal text-muted-foreground tabular-nums">
              {ids.length}/{limit}
            </span>
          )}
        </div>
      )}
      <div
        className={
          cover
            ? 'grid max-w-xs grid-cols-1 gap-2'
            : 'grid grid-cols-4 gap-2 @lg:grid-cols-6 @2xl:grid-cols-8'
        }
      >
        {ids.map((id, index) => (
          <ImageTile
            key={id}
            id={id}
            cover={cover}
            index={index}
            label={label}
            name={name}
            disabled={disabled}
            thumbnail={thumbnail}
            onMain={() => setIds([id, ...ids.filter((item) => item !== id)])}
            onRemove={() => {
              setIds(ids.filter((item) => item !== id));
              onEdit?.();
            }}
          />
        ))}
        {!disabled && (cover ? !ids.length : ids.length < limit) && (
          <AddTile
            label={label}
            cover={cover}
            uploading={upload.isPending}
            multiple={!cover}
            onFiles={(files) => {
              if (files.length) upload.mutate(files);
            }}
          />
        )}
      </div>
      {disabled && !ids.length && (
        <span className="text-xs text-muted-foreground">{t('No images')}</span>
      )}
      <ErrorText error={upload.error} />
    </fieldset>
  );
};
