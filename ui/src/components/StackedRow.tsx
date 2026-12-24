import { Label, type PanelFormRow } from 'erxes-ui';
import type { ComponentProps } from 'react';

/** A form row for a wide page: `PanelFormRow`'s props, with the label above the control. */
export const StackedRow = ({
  label,
  required,
  error,
  hint,
  htmlFor,
  children,
}: ComponentProps<typeof PanelFormRow>) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <Label variant="muted" htmlFor={htmlFor}>
      {label}
      {required && (
        <span aria-hidden className="text-destructive-text">
          {' *'}
        </span>
      )}
    </Label>
    {children}
    {error ? (
      <p id={htmlFor && `${htmlFor}-error`} className="text-xs text-destructive-text">
        {error}
      </p>
    ) : (
      hint && <p className="text-xs text-muted-foreground">{hint}</p>
    )}
  </div>
);
