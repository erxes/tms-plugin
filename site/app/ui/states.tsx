import { CircleAlert, SearchX } from 'lucide-react';
import type { ReactNode } from 'react';

export const Skeleton = ({ className = '' }: { className?: string }) => (
  <div aria-hidden className={`animate-pulse rounded-xl bg-sunken ${className}`} />
);

const Message = ({
  icon,
  title,
  text,
  action,
  alert = false,
}: {
  icon: ReactNode;
  title: string;
  text?: string;
  action?: ReactNode;
  alert?: boolean;
}) => (
  <div
    role={alert ? 'alert' : undefined}
    className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-sunken px-6 py-12 text-center"
  >
    <span className="text-muted">{icon}</span>
    <h2 className="font-display text-lg font-semibold">{title}</h2>
    {text && <p className="max-w-md text-sm text-muted">{text}</p>}
    {action}
  </div>
);

export const EmptyState = (props: { title: string; text?: string; action?: ReactNode }) => (
  <Message icon={<SearchX aria-hidden className="size-8" />} {...props} />
);

export const ErrorState = (props: { title: string; text?: string; action?: ReactNode }) => (
  <Message alert icon={<CircleAlert aria-hidden className="size-8" />} {...props} />
);
