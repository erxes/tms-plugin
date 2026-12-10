import type { IconPhotoPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useUpload, toast } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { uploadImage } from '@/tours/imageUpload.ts';

/** A core file's address for a signed-in member: core checks who asks, then sends it. */
export const fileUrl = (fileId: string) => `/core/v1/files/${encodeURIComponent(fileId)}/download`;

/** Files picked in the browser, sent to core's file storage, each resolved to its core id. */
export const useUploads = () => {
  const { remove } = useUpload();
  const { t } = useTranslation('tms');

  const upload = useMutation({
    mutationKey: ['tms', 'uploadImages'],
    mutationFn: async ({
      files,
      done,
    }: {
      files: File[];
      done: (fileId: string, file: File) => void;
    }) => {
      const results = await Promise.allSettled(files.map(uploadImage));

      for (const [index, result] of results.entries()) {
        const file = files[index];

        if (result.status === 'fulfilled' && file) done(result.value, file);
        else
          toast({
            variant: 'destructive',
            title: t('Could not upload {{names}}', { names: files[index]?.name ?? '' }),
          });
      }
    },
  });

  const send = (files: FileList | null, done: (fileId: string, file: File) => void) => {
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
  multiple,
  disabled,
  onFiles,
}: {
  label: string;
  icon: typeof IconPhotoPlus;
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
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Icon />
        {label}
      </Button>
    </>
  );
};
