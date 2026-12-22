import { AppBreadcrumb, type Crumb, cn, PageContainer, PageHeader } from 'erxes-ui';
import type { ComponentType, ReactNode } from 'react';
import { reasonsOf } from '~/lib/mutate.ts';

/** A page: breadcrumbs and actions on top, scrolling content below. */
export const Page = ({
  icon: Icon,
  crumbs,
  actions,
  wrapHeader,
  bar,
  bodyClassName,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  crumbs: Crumb[];
  actions?: ReactNode;
  wrapHeader?: boolean;
  bar?: ReactNode;
  bodyClassName?: string;
  children: ReactNode;
}) => (
  <PageContainer>
    <PageHeader variant={wrapHeader ? 'wrap' : 'default'}>
      <PageHeader.Start className={wrapHeader ? 'min-w-0 max-w-full overflow-x-auto' : undefined}>
        <AppBreadcrumb
          items={crumbs.map((crumb, index) => (index === 0 ? { ...crumb, icon: Icon } : crumb))}
        />
      </PageHeader.Start>
      {actions && (
        <PageHeader.End className={wrapHeader ? 'ml-auto min-w-0 max-w-full' : undefined}>
          {actions}
        </PageHeader.End>
      )}
    </PageHeader>
    {bar}
    <div className={cn('relative min-h-0 flex-1 overflow-auto', bodyClassName)}>{children}</div>
  </PageContainer>
);

/** A titled block inside a page. */
export const Section = ({
  title,
  compact = false,
  actions,
  children,
}: {
  title: ReactNode;
  compact?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <section className={cn('flex flex-col', compact ? 'gap-2' : 'gap-3')}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className={compact ? 'text-xs font-medium' : 'text-sm font-semibold'}>{title}</h2>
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
