import { IconMessage } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTextarea } from './Forms.tsx';
import { SaveForm } from './SaveForm.tsx';

export const ReasonForm = ({
  title,
  submit,
  mutation,
  reasons = [],
  onSubmit,
  onCancel,
  children,
}: {
  /** Left out in a `FormSheet`, which has its own. */
  title?: string;
  submit: string;
  mutation: { error: { message: string } | null; isPending: boolean };
  reasons?: string[];
  onSubmit: (reason: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const [reason, setReason] = useState('');

  const form = (
    <SaveForm
      save={() => onSubmit(reason.trim())}
      error={mutation.error}
      pending={mutation.isPending}
      submit={submit}
      onCancel={onCancel}
    >
      {children}
      <FormTextarea
        label={t('Reason')}
        icon={IconMessage}
        name="reason"
        required
        rows={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      {reasons.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {t('Or pick one:')}
          {reasons.map((choice) => (
            <Button
              key={choice}
              type="button"
              size="sm"
              variant={reason === choice ? 'secondary' : 'outline'}
              aria-pressed={reason === choice}
              onClick={() => setReason(choice)}
            >
              {choice}
            </Button>
          ))}
        </div>
      )}
    </SaveForm>
  );

  return title ? <PanelSection title={title}>{form}</PanelSection> : form;
};
