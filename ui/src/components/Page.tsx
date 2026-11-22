import { AppBreadcrumb, type Crumb, PageContainer, PageHeader } from 'erxes-ui';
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
    <header className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">{title}</h2>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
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

/** One figure with its name. */
export const Stat = ({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) => (
  <div className="flex flex-col gap-1 rounded-lg border p-4">
    <span className="text-xs text-muted-foreground">{label}</span>
    <span className="text-xl font-semibold">{value}</span>
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
  </div>
);
