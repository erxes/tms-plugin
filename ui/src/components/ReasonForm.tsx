import { IconMessage } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTextarea, SaveForm } from './Forms.tsx';

export const ReasonForm = ({
  title,
  submit,
  mutation,
  reasons = [],
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  submit: string;
  mutation: { error: { message: string } | null; isPending: boolean };
  reasons?: string[];
  onSubmit: (reason: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const [reason, setReason] = useState('');

  return (
    <PanelSection title={title}>
      <SaveForm
        save={() => onSubmit(reason.trim())}
        error={mutation.error}
        pending={mutation.isPending}
        submit={submit}
        onCancel={onCancel}
      >
        {children}
        {reasons.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {reasons.map((choice) => (
              <Button
                key={choice}
                type="button"
                size="sm"
                variant={reason === choice ? 'default' : 'outline'}
                aria-pressed={reason === choice}
                onClick={() => setReason(choice)}
              >
                {choice}
              </Button>
            ))}
          </div>
        )}
        <FormTextarea
          label={t('Reason')}
          icon={IconMessage}
          name="reason"
          required
          rows={3}
          value={reason}
          hint={reasons.length ? t('Pick one above or type your own.') : undefined}
          onChange={(event) => setReason(event.target.value)}
        />
      </SaveForm>
    </PanelSection>
  );
};
