import { IconLoader2, IconPhotoPlus } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useRef, useState } from 'react';

/** A dashed tile that opens the file picker, or takes images dropped on it. */
export const AddTile = ({
  label,
  title,
  hint,
  className,
  uploading,
  multiple,
  onFiles,
}: {
  /** Names the file input. */
  label: string;
  title: string;
  hint?: string;
  className: string;
  uploading: boolean;
  multiple: boolean;
  onFiles: (files: File[]) => void;
}) => {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <>
      <button
        type="button"
        disabled={uploading}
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
        className={cn(
          'flex items-center justify-center gap-1 rounded-lg border-2 border-dashed px-2 text-center text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary disabled:pointer-events-none',
          over && 'border-primary bg-primary/5 text-primary',
          className,
        )}
      >
        {uploading ? (
          <IconLoader2 aria-hidden className="size-5 animate-spin" />
        ) : (
          <IconPhotoPlus aria-hidden className="size-5" />
        )}
        <span className="font-medium">{title}</span>
        {hint && <span>{hint}</span>}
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
