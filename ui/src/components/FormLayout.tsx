import { Button, PanelFormLayout, Spinner, useFocusFirstField } from 'erxes-ui';
import { type ComponentProps, createContext, use, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useHotkeys } from 'react-hotkeys-hook';
import { useTranslation } from 'react-i18next';
import { dismissSuccess } from '~/lib/mutate.ts';
import { useErrors } from './Forms.tsx';
import { useConfirmDiscard } from './LeaveGuard.tsx';

interface Actions {
  target: HTMLDivElement | null;
  dirty: boolean;
}

type LayoutProps = ComponentProps<typeof PanelFormLayout> & {
  formId: string;
  readOnly: boolean;
};

export const FormActions = createContext<Actions | null>(null);

export const FormLayout = (props: LayoutProps) => {
  const actions = use(FormActions);

  return actions ? <ExternalForm {...props} {...actions} /> : <PanelForm {...props} />;
};

/** Its save bar is at the bottom of the side panel, where toasts show. */
const PanelForm = (props: LayoutProps) => {
  useEffect(dismissSuccess, []);

  return <PanelFormLayout {...props} />;
};

/** Only the current step owns these buttons. Its form still handles Enter and validation. */
const ExternalForm = ({
  target,
  dirty,
  formId,
  children,
  saving = false,
  readOnly,
  onCancel,
  saveLabel,
}: LayoutProps & Actions) => {
  const { t } = useTranslation('tms');
  const body = useRef<HTMLDivElement>(null);
  const confirmDiscard = useConfirmDiscard();
  const disabled = saving || readOnly;

  const problems = useErrors();

  useFocusFirstField(body);

  // Save stays in view even when the field that needs attention is off screen.
  useEffect(() => {
    if (Object.keys(problems).length) {
      body.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [problems]);

  // Menus, dialogs and fields outside this form keep their own Escape.
  const cancel = async () => {
    if (!dirty || (await confirmDiscard())) onCancel();
  };

  useHotkeys('esc', () => void cancel(), {
    enabled: !disabled,
    enableOnFormTags: true,
    enableOnContentEditable: true,
    preventDefault: true,
    ignoreEventWhen: (event) =>
      event.defaultPrevented ||
      event.isComposing ||
      event.repeat ||
      !(event.target instanceof Element) ||
      !body.current?.contains(event.target) ||
      Boolean(event.target.closest('[aria-expanded="true"]')),
  });

  return (
    <div ref={body} className="p-3" aria-busy={saving}>
      {children}
      {target &&
        createPortal(
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" disabled={disabled} onClick={onCancel}>
              {t('Cancel')}
            </Button>
            <Button
              type="submit"
              form={formId}
              disabled={disabled}
              className="h-auto min-h-7 min-w-0 flex-1 whitespace-normal"
            >
              {saving && <Spinner size="sm" />}
              {saveLabel}
            </Button>
          </div>,
          target,
        )}
    </div>
  );
};
