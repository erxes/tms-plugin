import { cn, Skeleton, useFormat } from 'erxes-ui';
import { type ComponentType, type ReactNode, useId } from 'react';
import { Link } from 'react-router-dom';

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
      <header className="flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b px-4 py-2">
        <h2 id={heading} className="text-sm font-semibold">
          {title}
        </h2>
        {aside && <span className="text-xs text-muted-foreground tabular-nums">{aside}</span>}
      </header>
      <div className="flex flex-1 flex-col gap-3 p-4">{children}</div>
    </section>
  );
};

export const percent = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 100) : 0;

/** A count, or its placeholder while it loads. */
export const Figure = ({ value }: { value: number | undefined }) => {
  const fmt = useFormat();

  return value === undefined ? <Skeleton className="h-6 w-10" /> : fmt.number(value);
};

/** One cell of a figure strip: its name, its figure and a line under it; with `to`, it opens a list. */
export const Kpi = ({
  icon: Icon,
  name,
  value,
  hint,
  alert,
  to,
}: {
  icon: ComponentType<{ className?: string }>;
  name: string;
  value: ReactNode;
  hint?: ReactNode;
  alert?: 'warning' | 'danger' | false;
  to?: string;
}) => {
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5 shrink-0" />
        <span>{name}</span>
      </span>
      <span
        className={cn(
          'text-lg leading-tight font-medium tabular-nums',
          alert === 'warning' && 'text-warning-text',
          alert === 'danger' && 'text-destructive-text',
        )}
      >
        {value}
      </span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </>
  );

  const box = 'flex min-w-0 flex-col gap-1 px-3 py-3';

  return to ? (
    <Link to={to} className={cn(box, 'transition-colors hover:bg-accent/50')}>
      {body}
    </Link>
  ) : (
    <div className={cn(box, !hint && 'justify-between')}>{body}</div>
  );
};

const STRIP_COLUMNS = {
  3: 'sm:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'sm:grid-cols-3 lg:grid-cols-6',
} as const;

/** A page's headline figures in one framed strip, two to a row on phones. */
export const KpiStrip = ({
  columns = 4,
  label,
  children,
}: {
  columns?: keyof typeof STRIP_COLUMNS;
  label?: string;
  children: ReactNode;
}) => (
  <section
    aria-label={label}
    className={cn(
      'grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border [&>*]:bg-background',
      STRIP_COLUMNS[columns],
    )}
  >
    {children}
  </section>
);
