import { Sheet } from 'erxes-ui';
import { type ReactNode, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FormActions } from './FormLayout.tsx';
import { useConfirmDiscard } from './LeaveGuard.tsx';

/**
 * The side panel a list or card opens its form in, over the page: to add a row, or change one.
 * A record with a page of its own opens in core's panel instead, with `useOpenRecord`.
 */
export const FormSheet = ({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  /** What the form is about, when the title is an action: the service asked for, the payable. */
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const touched = useRef(false);
  const confirmDiscard = useConfirmDiscard(t('What you typed here is not saved.'));

  const leave = async () => {
    if (!touched.current || (await confirmDiscard())) onClose();
  };

  return (
    <Sheet
      open
      onOpenChange={(_open, { reason, event }) => {
        // The form asks for itself on Escape; a picker in it keeps its own.
        if (reason === 'escape-key' && event.defaultPrevented) return;

        void leave();
      }}
    >
      <Sheet.View
        size="lg"
        onInput={() => {
          touched.current = true;
        }}
      >
        <Sheet.Header>
          <Sheet.Title>{title}</Sheet.Title>
          <Sheet.Description className={description ? undefined : 'sr-only'}>
            {description ?? title}
          </Sheet.Description>
          <Sheet.Close />
        </Sheet.Header>
        <div className="flex min-h-0 flex-1 flex-col bg-background">
          {/* Its form keeps its own buttons, also over a page that shows its form's elsewhere. */}
          <FormActions value={null}>{children}</FormActions>
        </div>
      </Sheet.View>
    </Sheet>
  );
};
