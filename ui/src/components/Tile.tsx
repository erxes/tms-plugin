import { cn } from 'erxes-ui';
import { type ReactNode, useId } from 'react';

/** A dashboard tile, framed as core's home dashboard frames one. */
export const Tile = ({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) => {
  const heading = useId();

  return (
    <section
      aria-labelledby={heading}
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-background"
    >
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
        <h2 id={heading} className="truncate text-sm font-semibold">
          {title}
        </h2>
        {aside && <span className="text-sm text-muted-foreground tabular-nums">{aside}</span>}
      </header>
      <div className="flex flex-1 flex-col gap-3 p-4">{children}</div>
    </section>
  );
};

export const percent = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 100) : 0;

/** The tile's lead figure, large, with what it measures below. */
export const Lead = ({ value, caption }: { value: ReactNode; caption: ReactNode }) => (
  <div className="flex flex-col">
    <span className="text-2xl leading-tight font-semibold tabular-nums">{value}</span>
    <span className="text-xs text-muted-foreground">{caption}</span>
  </div>
);

const ROW = 'flex items-center gap-2 text-sm';

/**
 * A legend row: the part's colour, its name, its count and its share. `alert` marks a count that
 * needs action; with `onClick`, the row filters by its part and `pressed` shows it does.
 */
export const Row = ({
  fill,
  name,
  value,
  share,
  alert,
  onClick,
  pressed,
}: {
  fill?: string;
  name: string;
  value: ReactNode;
  share?: number;
  alert?: 'warning' | 'danger' | false;
  onClick?: () => void;
  pressed?: boolean;
}) => {
  const body = (
    <>
      {fill && <span className={cn('size-2 shrink-0 rounded-full', fill)} />}
      <span className="min-w-0 flex-1 truncate text-left text-muted-foreground">{name}</span>
      <span
        className={cn(
          'font-medium tabular-nums',
          alert === 'warning' && 'text-warning-text',
          alert === 'danger' && 'text-destructive-text',
        )}
      >
        {value}
      </span>
      {share !== undefined && (
        <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{share}%</span>
      )}
    </>
  );

  return onClick ? (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        ROW,
        '-mx-2 self-stretch rounded-md px-2 py-1 transition-colors hover:bg-accent',
        pressed && 'bg-accent',
      )}
    >
      {body}
    </button>
  ) : (
    <div className={ROW}>{body}</div>
  );
};
