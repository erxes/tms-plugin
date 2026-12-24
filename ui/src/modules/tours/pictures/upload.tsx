import type { IconPhotoPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useUpload } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { notifyError, notifySuccess, reasonsOf } from '~/lib/mutate.ts';
import { uploadFile } from '~/lib/uploadFile.ts';

/** A core file's address for a signed-in member: core checks who asks, then sends it. */
export const fileUrl = (fileId: string) => `/core/v1/files/${encodeURIComponent(fileId)}/download`;

type Attach = (fileId: string, file: File) => void | Promise<unknown>;

/** Files picked in the browser, sent to core's file storage, each resolved to its core id. */
export const useUploads = () => {
  const { remove } = useUpload();
  const { t } = useTranslation('tms');

  const upload = useMutation({
    mutationKey: ['tms', 'uploadImages'],
    onError: notifyError,
    onSuccess: () => notifySuccess(t('Upload complete')),
    mutationFn: async ({ files, done }: { files: File[]; done: Attach }) => {
      if (files.some((file) => !file.type.startsWith('image/')))
        throw new Error(t('Choose image files'));

      const results = await Promise.allSettled(files.map(uploadFile));
      const failed = files.filter((_, index) => results[index]?.status === 'rejected');

      // A tour photo must also be attached by the API. Wait for the whole selection before reporting success.
      const attached = await Promise.allSettled(
        results.map(async (result, index) => {
          const file = files[index];

          if (result.status === 'fulfilled' && file) await done(result.value, file);
        }),
      );

      const refused = attached.find((result) => result.status === 'rejected');
      const problems = [];

      if (failed.length)
        problems.push(
          t('Could not upload {{names}}', { names: failed.map((file) => file.name).join(', ') }),
        );

      if (refused)
        problems.push(...reasonsOf(refused.reason instanceof Error ? refused.reason : new Error()));

      if (problems.length) throw new Error(problems.join('; '));
    },
  });

  const send = (files: FileList | File[] | null, done: Attach) => {
    if (files?.length) upload.mutate({ files: Array.from(files), done });
  };

  /** Deletes a file in core once nothing in TMS shows it any more. */
  const release = (fileId: string) =>
    void remove({ fileName: fileUrl(fileId), afterRemove: () => undefined });

  return { send, release, sending: upload.isPending };
};

/** A hidden file input with a button that opens it, for one picture or many. */
export const PickFiles = ({
  label,
  icon: Icon,
  compact,
  multiple,
  disabled,
  onFiles,
}: {
  label: string;
  icon: typeof IconPhotoPlus;
  /** The icon alone, named by its label. */
  compact?: boolean;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: FileList | null) => void;
}) => {
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          onFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <Button
        type="button"
        variant={compact ? 'ghost' : 'outline'}
        size={compact ? 'icon' : 'sm'}
        aria-label={label}
        title={compact ? label : undefined}
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Icon />
        {!compact && label}
      </Button>
    </>
  );
};
