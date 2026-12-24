import { Label, PanelFormRow } from 'erxes-ui';
import { type ComponentProps, createContext, use } from 'react';

type RowProps = ComponentProps<typeof PanelFormRow> & {
  /** Names a control that is not one input, such as a list of boxes. */
  labelId?: string;
  /** On a wide page the row takes both columns. */
  wide?: boolean;
};

/** A form row for a wide page: `PanelFormRow`'s props, with the label above the control. */
export const StackedRow = ({
  label,
  required,
  error,
  hint,
  htmlFor,
  labelId,
  wide,
  children,
}: RowProps) => (
  <div
    className={
      wide ? 'col-span-full flex min-w-0 flex-col gap-1.5' : 'flex min-w-0 flex-col gap-1.5'
    }
  >
    <Label id={labelId ?? (htmlFor && `${htmlFor}-label`)} variant="muted" htmlFor={htmlFor}>
      {label}
      {required && (
        <span aria-hidden className="text-destructive-text">
          {' *'}
        </span>
      )}
    </Label>
    {children}
    {error ? (
      <p id={htmlFor && `${htmlFor}-note`} role="alert" className="text-xs text-destructive-text">
        {error}
      </p>
    ) : (
      hint && (
        <p id={htmlFor && `${htmlFor}-note`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )
    )}
  </div>
);

/** True on a page wide enough for `StackedRow`s in two columns; the side panel's are in one. */
export const StackedForm = createContext(false);

/** A form's row as its place lays rows out. */
export const FormRow = ({ labelId, wide, ...props }: RowProps) =>
  use(StackedForm) ? (
    <StackedRow {...props} labelId={labelId} wide={wide} />
  ) : (
    <PanelFormRow {...props} />
  );

/** What `PanelFormRow` tells its control by itself, for the control of a `StackedRow`. */
export const useRowState = (id: string, error?: string, hint?: string) =>
  use(StackedForm)
    ? {
        'aria-invalid': !!error,
        'aria-describedby': error || hint ? `${id}-note` : undefined,
      }
    : {};

/** Names a button that opens a picker by its row's label and the value it shows. */
export const usePickerLabel = (id: string) =>
  use(StackedForm) ? { 'aria-labelledby': `${id}-label ${id}` } : {};
