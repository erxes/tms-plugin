import { X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

// A modal on the browser's own <dialog>: it keeps focus inside, closes on Escape and gives focus
// back to what opened it. `side` makes it a drawer from the left or the right edge.

const PLACES = {
  center:
    'm-auto h-dvh max-h-none w-full max-w-none rounded-none p-0 sm:h-auto sm:max-h-5/6 sm:max-w-5xl sm:rounded-2xl',
  right: 'ml-auto mr-0 h-dvh max-h-none w-full max-w-sm rounded-none p-0',
  left: 'mr-auto ml-0 h-dvh max-h-none w-full max-w-sm rounded-none p-0',
} as const;

export const Dialog = ({
  open,
  onClose,
  title,
  closeLabel,
  side = 'center',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  side?: keyof typeof PLACES;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;

    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();

    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      className={`bg-raised text-ink shadow-2xl ${PLACES[side]}`}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="inline-flex size-10 items-center justify-center rounded-full text-ink hover:bg-sunken"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </dialog>
  );
};
