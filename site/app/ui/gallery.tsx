import { ChevronLeft, ChevronRight, Images } from 'lucide-react';
import { useState } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import { useTranslation } from 'react-i18next';
import { Dialog } from './dialog.tsx';
import { Picture } from './picture.tsx';

export interface Photo {
  url: string;
  alt: string;
  caption: string;
}

/**
 * How the cover and the pictures beside it share the space, by how many are beside it: the cover
 * large and the rest filling the grid, never leaving an empty cell.
 */
const LAYOUTS: Record<number, { grid: string; cover: string }> = {
  1: { grid: 'md:grid-cols-2', cover: 'md:aspect-4/3' },
  2: {
    grid: 'md:grid-cols-3 md:grid-rows-2',
    cover: 'md:col-span-2 md:row-span-2 md:aspect-auto md:h-full',
  },
  3: {
    grid: 'md:grid-cols-4 md:grid-rows-2',
    cover: 'md:col-span-2 md:row-span-2 md:aspect-auto md:h-full',
  },
  4: {
    grid: 'md:grid-cols-4 md:grid-rows-2',
    cover: 'md:col-span-2 md:row-span-2 md:aspect-auto md:h-full',
  },
};

const stepButton =
  'inline-flex size-10 items-center justify-center rounded-full border border-line hover:bg-sunken';

/** Every picture with its caption, one at a time; the arrow keys and buttons step through them. */
const Viewer = ({
  photos,
  name,
  open,
  onStep,
  onClose,
}: {
  photos: Photo[];
  name: string;
  open: number | null;
  onStep: (by: number) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const current = open === null ? undefined : photos[open];

  useHotkeys('right', () => onStep(1), { enabled: open !== null });
  useHotkeys('left', () => onStep(-1), { enabled: open !== null });

  return (
    <Dialog open={open !== null} onClose={onClose} title={name} closeLabel={t('Close')}>
      {current && (
        <figure className="flex flex-col gap-3 p-4">
          <div className="overflow-hidden rounded-xl bg-sunken">
            <img
              src={current.url}
              alt={current.alt || name}
              className="mx-auto max-h-svh object-contain"
            />
          </div>
          <figcaption className="flex items-center justify-between gap-3 text-sm text-muted">
            <span className="min-w-0">{current.caption}</span>
            <span className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => onStep(-1)}
                aria-label={t('Previous picture')}
                className={stepButton}
              >
                <ChevronLeft aria-hidden className="size-5" />
              </button>
              <span aria-live="polite">
                {t('{{current}} of {{total}}', { current: (open ?? 0) + 1, total: photos.length })}
              </span>
              <button
                type="button"
                onClick={() => onStep(1)}
                aria-label={t('Next picture')}
                className={stepButton}
              >
                <ChevronRight aria-hidden className="size-5" />
              </button>
            </span>
          </figcaption>
        </figure>
      )}
    </Dialog>
  );
};

/**
 * The tour's pictures: the cover large, up to four beside it, and all of them in the viewer.
 * Without pictures, the company's colours, as decoration: nothing to press or read out.
 */
export const Gallery = ({ photos, name }: { photos: Photo[]; name: string }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState<number | null>(null);
  const [cover, ...rest] = photos;
  const shown = rest.slice(0, 4);
  const coverLayout = LAYOUTS[shown.length]?.cover ?? 'md:aspect-21/9';

  const step = (by: number) =>
    setOpen((index) => (index === null ? index : (index + by + photos.length) % photos.length));

  return (
    <div className="relative">
      <div
        className={`grid gap-2 overflow-hidden rounded-2xl ${LAYOUTS[shown.length]?.grid ?? ''}`}
      >
        {cover ? (
          <button
            type="button"
            onClick={() => setOpen(0)}
            aria-label={t('Open the pictures')}
            className={`relative aspect-video w-full overflow-hidden bg-sunken ${coverLayout}`}
          >
            <Picture
              src={cover.url}
              alt={cover.alt || name}
              eager
              sizes="(min-width: 768px) 50vw, 100vw"
            />
          </button>
        ) : (
          // No pictures yet: the company's colours, which say nothing to a screen reader.
          <div className="relative aspect-video w-full overflow-hidden bg-sunken md:aspect-21/9">
            <Picture alt="" eager />
          </div>
        )}
        {shown.map((photo, index) => (
          <button
            key={photo.url}
            type="button"
            onClick={() => setOpen(index + 1)}
            aria-label={photo.alt || t('Picture {{number}}', { number: index + 2 })}
            className={`relative hidden aspect-4/3 overflow-hidden bg-sunken md:block ${
              shown.length === 3 && index === 2 ? 'md:col-span-2 md:aspect-auto' : ''
            }`}
          >
            <Picture src={photo.url} alt="" sizes="25vw" />
          </button>
        ))}
      </div>
      {photos.length > 1 && (
        <button
          type="button"
          onClick={() => setOpen(0)}
          className="absolute right-3 bottom-3 inline-flex items-center gap-2 rounded-full bg-surface/95 px-4 py-2 text-sm font-medium text-ink shadow-md hover:bg-surface"
        >
          <Images aria-hidden className="size-4" />
          {t('All {{count}} pictures', { count: photos.length })}
        </button>
      )}
      <Viewer photos={photos} name={name} open={open} onStep={step} onClose={() => setOpen(null)} />
    </div>
  );
};
