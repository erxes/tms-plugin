import { Mountain } from 'lucide-react';

/**
 * A tour picture filling its box, or, without one, the company's colours with a mountain, so a
 * card never shows a broken image. `eager` for the first picture a page shows.
 */
export const Picture = ({
  src,
  alt,
  eager = false,
  sizes = '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw',
  className = '',
}: {
  src?: string | null;
  alt: string;
  eager?: boolean;
  sizes?: string;
  className?: string;
}) =>
  src ? (
    <img
      src={src}
      alt={alt}
      sizes={sizes}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : 'auto'}
      decoding="async"
      className={`size-full object-cover ${className}`}
    />
  ) : (
    <div
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      className={`flex size-full items-center justify-center bg-linear-to-br from-brand to-accent ${className}`}
    >
      <Mountain aria-hidden className="size-1/4 text-brand-fg opacity-40" strokeWidth={1.25} />
    </div>
  );
