import { Breadcrumb, Button, buttonVariants, PageContainer, PageHeader } from 'erxes-ui';
import { type ElementType, Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { reasonsOf } from '../lib/mutate.ts';

export interface Crumb {
  label: string;
  to?: string;
}

/** A page: breadcrumbs and actions on top, scrolling content below. */
export const Page = ({
  icon: Icon,
  crumbs,
  actions,
  bar,
  children,
}: {
  icon: ElementType;
  crumbs: Crumb[];
  actions?: ReactNode;
  bar?: ReactNode;
  children: ReactNode;
}) => (
  <PageContainer>
    <PageHeader>
      <PageHeader.Start>
        <Breadcrumb>
          <Breadcrumb.List>
            {crumbs.map((crumb, index) => (
              <Fragment key={`${crumb.label}|${crumb.to ?? ''}`}>
                <Breadcrumb.Item>
                  {crumb.to ? (
                    <Link to={crumb.to} className={buttonVariants({ variant: 'ghost' })}>
                      {index === 0 && <Icon />}
                      {crumb.label}
                    </Link>
                  ) : (
                    <Button variant="ghost" tabIndex={-1}>
                      {index === 0 && <Icon />}
                      {crumb.label}
                    </Button>
                  )}
                </Breadcrumb.Item>
                {index < crumbs.length - 1 && <Breadcrumb.Separator />}
              </Fragment>
            ))}
          </Breadcrumb.List>
        </Breadcrumb>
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

/** A label above a control. */
export const Field = ({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-2">
    <label htmlFor={htmlFor} className="text-sm font-medium">
      {label}
    </label>
    {children}
  </div>
);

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
