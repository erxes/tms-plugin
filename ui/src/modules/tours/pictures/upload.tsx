import type { IconPhotoPlus } from '@tabler/icons-react';
import { Button, useUpload } from 'erxes-ui';
import { useRef } from 'react';

/** The file id in the address core's upload gives back: `/core/v1/files/<id>/download`. */
const fileIdOf = (address: string) => /\/files\/([^/?#]+)\/download/.exec(address)?.[1];

/** A core file's address for a signed-in member: core checks who asks, then sends it. */
export const fileUrl = (fileId: string) => `/core/v1/files/${encodeURIComponent(fileId)}/download`;

/** Files picked in the browser, sent to core's file storage, each resolved to its core id. */
export const useUploads = () => {
  const { upload, remove, isLoading } = useUpload();

  const send = (files: FileList | null, done: (fileId: string) => void) =>
    upload({
      files,
      afterUpload: ({ response }) => {
        const id = fileIdOf(response);

        if (id) done(id);
      },
    });

  /** Deletes a file in core once nothing in TMS shows it any more. */
  const release = (fileId: string) =>
    void remove({ fileName: fileUrl(fileId), afterRemove: () => undefined });

  return { send, release, sending: isLoading };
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
