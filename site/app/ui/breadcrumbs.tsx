import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';

export const Breadcrumbs = ({
  label,
  trail,
}: {
  label: string;
  trail: { label: string; to?: string }[];
}) => (
  <nav aria-label={label} className="text-sm text-muted">
    <ol className="flex flex-wrap items-center gap-1.5">
      {trail.map((step, index) => (
        <li key={step.label} className="flex min-w-0 items-center gap-1.5">
          {index > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0" />}
          {step.to ? (
            <Link to={step.to} className="hover:text-ink hover:underline">
              {step.label}
            </Link>
          ) : (
            <span aria-current="page" className="truncate text-ink">
              {step.label}
            </span>
          )}
        </li>
      ))}
    </ol>
  </nav>
);
