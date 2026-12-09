import { ChevronDown, Search } from 'lucide-react';
import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useId,
} from 'react';

// Native form controls, styled: they work without JavaScript, with the keyboard and with screen
// readers as browsers make them.

const CONTROL =
  'h-11 w-full min-w-0 rounded-xl border border-line-strong bg-raised px-3.5 text-sm text-ink placeholder:text-muted transition hover:border-muted focus:border-brand-ink';

/** What a control gets from its field: its id, and the hint and error that describe it. */
export interface FieldIds {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

export const Field = ({
  label,
  hint,
  error,
  optional,
  children,
}: {
  label: string;
  hint?: string;
  /** What is wrong with the value, said under it and read with the control. */
  error?: string;
  /** Words saying the field may stay empty, shown after the label. */
  optional?: string;
  children: (ids: FieldIds) => ReactNode;
}) => {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {optional && <span className="ml-1 font-normal text-muted">({optional})</span>}
      </label>
      {children({
        id,
        ...(described && { 'aria-describedby': described }),
        ...(error && { 'aria-invalid': true as const }),
      })}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
};

export const Input = ({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) => (
  <input className={`${CONTROL} aria-invalid:border-danger ${className}`} {...props} />
);

export const TextArea = ({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea
    className={`${CONTROL} h-auto min-h-24 py-2.5 aria-invalid:border-danger ${className}`}
    {...props}
  />
);

/** A tick box with its words, the whole row clickable. */
export const Check = ({
  label,
  hint,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; hint?: string }) => (
  <label className="flex cursor-pointer items-start gap-3 text-sm">
    <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand" {...props} />
    <span className="flex flex-col gap-0.5">
      <span className="font-medium text-ink">{label}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </span>
  </label>
);

export const Select = ({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) => (
  <span className={`relative flex min-w-0 ${className}`}>
    <select className={`${CONTROL} appearance-none pr-10`} {...props}>
      {children}
    </select>
    <ChevronDown
      aria-hidden
      className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted"
    />
  </span>
);

/** A search box with its icon; the form around it decides where it goes. */
export const SearchField = ({
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement>) => (
  <span className={`relative flex min-w-0 ${className}`}>
    <Search
      aria-hidden
      className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted"
    />
    <input type="search" className={`${CONTROL} pl-10`} {...props} />
  </span>
);
