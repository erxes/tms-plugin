import { AppBreadcrumb, type Crumb, cn, PageContainer, PageHeader } from 'erxes-ui';
import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { reasonsOf } from '~/lib/mutate.ts';

/** A page: breadcrumbs and actions on top, scrolling content below. */
export const Page = ({
  icon: Icon,
  crumbs,
  actions,
  bar,
  bodyClassName,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  crumbs: Crumb[];
  actions?: ReactNode;
  bar?: ReactNode;
  bodyClassName?: string;
  children: ReactNode;
}) => (
  <PageContainer>
    <PageHeader>
      <PageHeader.Start>
        <AppBreadcrumb
          items={crumbs.map((crumb, index) => (index === 0 ? { ...crumb, icon: Icon } : crumb))}
        />
      </PageHeader.Start>
      {actions && <PageHeader.End>{actions}</PageHeader.End>}
    </PageHeader>
    {bar}
    <div className={cn('relative min-h-0 flex-1 overflow-auto', bodyClassName)}>{children}</div>
  </PageContainer>
);

/** A titled block inside a page. */
export const Section = ({
  title,
  actions,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <section className="flex flex-col gap-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
    {children}
  </section>
);

/** An error from the API, shown where the data would be, one line per refused field. */
export const ErrorText = ({ error }: { error: { message: string } | null | undefined }) =>
  error ? (
    <div role="alert" className="flex flex-col gap-1 text-sm text-destructive">
      {reasonsOf(error).map((reason) => (
        <p key={reason}>{reason}</p>
      ))}
    </div>
  ) : null;

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'bg-accent text-foreground',
  info: 'bg-info/10 text-info',
  success: 'bg-success/10 text-success-text',
  warning: 'bg-warning/10 text-warning-text',
  danger: 'bg-destructive/10 text-destructive-text',
};

// Two to a row on phones: the icon sits above the figure there.
const STAT_BOX =
  'flex h-full flex-col items-start gap-2 rounded-lg border bg-background p-3 sm:flex-row sm:gap-3 sm:p-4';

/**
 * One figure with its name, as eCommerce's overview cards show one: a tinted icon beside it.
 * With `to`, the card opens that page.
 */
export const Stat = ({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
  to,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: ComponentType<{ className?: string }>;
  tone?: Tone;
  to?: string;
}) => {
  const body = (
    <>
      <span
        className={cn('flex size-9 shrink-0 items-center justify-center rounded-md', TONES[tone])}
      >
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <div className="mt-0.5 text-lg leading-tight font-semibold break-words tabular-nums sm:text-2xl">
          {value}
        </div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </div>
    </>
  );

  return to ? (
    <Link
      to={to}
      className={cn(STAT_BOX, 'transition-colors hover:border-primary/40 hover:bg-accent/50')}
    >
      {body}
    </Link>
  ) : (
    <div className={STAT_BOX}>{body}</div>
  );
};
