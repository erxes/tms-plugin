import { AppBreadcrumb, type Crumb, cn, PageContainer, PageHeader } from 'erxes-ui';
import type { ComponentType, ReactNode } from 'react';
import { reasonsOf } from '~/lib/mutate.ts';

/** A page: breadcrumbs and actions on top, scrolling content below. */
export const Page = ({
  icon: Icon,
  crumbs,
  actions,
  bar,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  crumbs: Crumb[];
  actions?: ReactNode;
  bar?: ReactNode;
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
    <div className="relative min-h-0 flex-1 overflow-auto">{children}</div>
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

/** One figure with its name, as eCommerce's overview cards show one: a tinted icon beside it. */
export const Stat = ({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: ComponentType<{ className?: string }>;
  tone?: Tone;
}) => (
  // Two to a row on phones: the icon sits above the figure there.
  <div className="flex h-full flex-col items-start gap-2 rounded-lg border bg-background p-3 sm:flex-row sm:gap-3 sm:p-4">
    <span
      className={cn('flex size-9 shrink-0 items-center justify-center rounded-md', TONES[tone])}
    >
      <Icon className="size-5" />
    </span>
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg leading-tight font-semibold break-words tabular-nums sm:text-2xl">
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  </div>
);
