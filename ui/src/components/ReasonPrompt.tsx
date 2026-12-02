import { Button, Textarea, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** The reason box inside the confirm dialog, which renders outside the app's providers. */
const ReasonField = ({
  presets,
  placeholder,
  onChange,
}: {
  presets: string[];
  placeholder: string;
  onChange: (reason: string) => void;
}) => {
  const [reason, setReason] = useState(presets[0] ?? '');

  const choose = (value: string) => {
    setReason(value);
    onChange(value);
  };

  return (
    <div className="flex flex-col gap-2">
      {presets.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {presets.map((preset) => (
            <Button
              key={preset}
              type="button"
              size="sm"
              variant={preset === reason ? 'secondary' : 'outline'}
              onClick={() => choose(preset)}
            >
              {preset}
            </Button>
          ))}
        </div>
      )}
      <Textarea
        value={reason}
        placeholder={placeholder}
        maxLength={500}
        onChange={(event) => choose(event.target.value)}
      />
    </div>
  );
};

/**
 * Asks to confirm a destructive bulk action with a reason, offering the org's preset reasons;
 * resolves with the reason once confirmed and stays pending when the member backs out.
 */
export const useAskReason = (presets: string[] = []) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();

  return async (message: string, okLabel: string) => {
    let reason = presets[0] ?? '';

    await confirm({
      message,
      options: {
        okLabel,
        cancelLabel: t('Back'),
        variants: { ok: 'destructive' },
        content: (
          <ReasonField
            presets={presets}
            placeholder={t('Reason')}
            onChange={(value) => {
              reason = value;
            }}
          />
        ),
      },
    });

    return reason;
  };
};
