import { Button, Spinner } from 'erxes-ui';
import { type ReactNode, type SubmitEvent, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { notifyInvalid } from '~/lib/mutate.ts';
import { FormErrors, FormReadOnly, PICKED } from './Forms.tsx';
import { FormLayout } from './FormLayout.tsx';
import { ErrorText } from './Page.tsx';

type Field = HTMLInputElement | HTMLTextAreaElement;

type Translate = ReturnType<typeof useTranslation<'tms'>>['t'];

/**
 * What is wrong with a field, in the member's language: the browser words its own message in
 * the browser's language.
 */
const problemOf = (element: Field, t: Translate) => {
  const { validity } = element;

  if (
    validity.valueMissing ||
    (validity.patternMismatch && element.required && !element.value.trim())
  )
    return t('Fill this in');

  if (validity.badInput) return t('Enter a number');

  if (validity.typeMismatch) {
    return element.type === 'email' ? t('Enter an email address') : t('Enter a web address');
  }

  if (validity.rangeUnderflow) return t('At least {{min}}', { min: element.getAttribute('min') });

  if (validity.rangeOverflow) return t('At most {{max}}', { max: element.getAttribute('max') });

  if (validity.stepMismatch) return t('Enter a whole number');

  if (validity.tooLong) return t('At most {{max}} characters', { max: element.maxLength });

  return t('Check the format');
};

const problemsOf = (form: HTMLFormElement, t: Translate) => {
  const found: Record<string, string> = {};

  for (const element of form.elements) {
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) continue;

    if (!element.name || found[element.name]) continue;

    if (element.type === 'hidden') {
      if (element.hasAttribute(PICKED) && !element.value) {
        found[element.name] = t('Pick one');
        // Pickers store the value in a hidden input, outside native validation.
        element.dispatchEvent(new Event('invalid'));
      }
    } else if (!element.checkValidity()) {
      found[element.name] = problemOf(element, t);
    }
  }

  return found;
};

interface SaveFormProps {
  save: (form: FormData) => void;
  error: { message: string } | null;
  pending: boolean;
  submit?: string;
  onCancel?: () => void;
  /** Shows the form for a member who may look but not change it: every field and button is off. */
  readOnly?: boolean;
  lockWhileSaving?: boolean;
  children: ReactNode;
}

/** Checks the fields in the member's language on submit, then saves the form's data. */
const useChecked = (save: (form: FormData) => void) => {
  const { t } = useTranslation('tms');
  const [problems, setProblems] = useState<Record<string, string>>({});

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();

    const found = problemsOf(event.currentTarget, t);

    setProblems(found);

    if (Object.keys(found).length) notifyInvalid();
    else save(new FormData(event.currentTarget));
  };

  return { problems, onSubmit };
};

/** A form in the side panel: its rows, then Cancel and Save. */
export const SaveForm = ({
  save,
  error,
  pending,
  submit,
  onCancel,
  readOnly = false,
  lockWhileSaving = false,
  children,
}: SaveFormProps) => {
  const { t } = useTranslation('tms');
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const { problems, onSubmit } = useChecked(save);

  return (
    <form
      ref={form}
      id={id}
      noValidate
      onSubmit={(event) => {
        if (pending || readOnly) event.preventDefault();
        else onSubmit(event);
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <FormErrors value={problems}>
        <FormReadOnly value={readOnly}>
          <fieldset disabled={readOnly} className="contents">
            <FormLayout
              formId={id}
              readOnly={readOnly}
              onCancel={onCancel ?? (() => form.current?.reset())}
              saving={pending}
              saveLabel={submit ?? t('Save')}
            >
              <div className="flex min-w-0 flex-col gap-3">
                <fieldset disabled={lockWhileSaving && pending} className="contents">
                  {children}
                </fieldset>
                <ErrorText error={error} />
              </div>
            </FormLayout>
          </fieldset>
        </FormReadOnly>
      </FormErrors>
    </form>
  );
};

/**
 * A form inside a page's card: its rows, then Save, and Cancel with `onCancel`. Unlike the
 * panel's, it leaves the focus where it is when it shows.
 */
export const CardForm = ({
  save,
  error,
  pending,
  submit,
  onCancel,
  children,
  heading,
}: SaveFormProps & { heading?: ReactNode }) => {
  const { t } = useTranslation('tms');
  const { problems, onSubmit } = useChecked(save);

  const actions = (
    <div className="ml-auto flex justify-end gap-1">
      {onCancel && (
        <Button
          type="button"
          variant="ghost"
          size={heading ? 'default' : 'sm'}
          disabled={pending}
          onClick={onCancel}
        >
          {t('Cancel')}
        </Button>
      )}
      <Button type="submit" size={heading ? 'default' : 'sm'} disabled={pending}>
        {pending && <Spinner size="sm" />}
        {submit ?? t('Save')}
      </Button>
    </div>
  );

  return (
    <form
      noValidate
      onSubmit={(event) => {
        const form = event.currentTarget;
        onSubmit(event);

        if (heading)
          requestAnimationFrame(() => {
            const field = form.querySelector<HTMLInputElement>('input:invalid');

            if (field) {
              field.focus({ preventScroll: true });
              field.scrollIntoView({ block: 'nearest' });
            }
          });
      }}
      className={heading ? 'flex min-w-0 flex-1 flex-col gap-4' : 'flex flex-col gap-3'}
    >
      <FormErrors value={problems}>
        {heading && (
          <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b bg-background py-3">
            {heading}
            {actions}
          </header>
        )}
        {children}
        <ErrorText error={error} />
        {!heading && actions}
      </FormErrors>
    </form>
  );
};
