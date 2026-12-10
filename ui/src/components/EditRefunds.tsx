import type { Icon } from '@tabler/icons-react';
import {
  Button,
  PanelField,
  PanelFieldTrigger,
  PopoverScoped,
  RecordTableInlineCell,
} from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useConfirmDiscard } from './LeaveGuard.tsx';
import { ErrorText } from './Page.tsx';
import {
  RefundRules,
  type RefundTier,
  refundProblem,
  refundSummary,
  rowsOf,
  tiersOf,
} from './RefundRules.tsx';

const RefundEditor = ({
  value,
  onSave,
  onClose,
  onEdit,
  pending,
  error,
}: {
  value: RefundTier[];
  onSave: (next: RefundTier[]) => unknown;
  onEdit?: () => void;
  pending?: boolean;
  error?: Error | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [rows, setRows] = useState(() => rowsOf(value));
  const problem = refundProblem(rows, t);

  const save = async (next: RefundTier[]) => {
    const accepted = await Promise.resolve(onSave(next)).then(
      () => true,
      () => false,
    );

    if (accepted) onClose();
  };

  return (
    <fieldset disabled={pending} className="flex w-96 max-w-full flex-col gap-3 p-3">
      <div className="flex flex-col gap-1">
        <h4 className="text-sm font-medium">{t('Refund rules for this tour')}</h4>
        <p className="text-xs text-muted-foreground">
          {t(
            'These replace the rules in Settings for this tour. Without any, it uses the Settings rules.',
          )}
        </p>
      </div>
      <RefundRules
        rows={rows}
        whenEmpty={t('No rules here, so the Settings rules apply.')}
        onChange={(next) => {
          setRows(next);
          onEdit?.();
        }}
      />
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <ErrorText error={error} />
      <div className="flex items-center justify-end gap-2">
        {value.length > 0 && (
          <Button type="button" variant="ghost" className="mr-auto" onClick={() => void save([])}>
            {t('Use Settings rules')}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button type="button" disabled={Boolean(problem)} onClick={() => void save(tiersOf(rows))}>
          {t('Save')}
        </Button>
      </div>
    </fieldset>
  );
};

export const EditRefunds = ({
  label,
  icon,
  scope,
  value,
  onSave,
  onEdit,
  onDiscard,
  pending,
  error,
}: {
  label: string;
  icon: Icon;
  scope: string;
  value: RefundTier[];
  onSave: (next: RefundTier[]) => unknown;
  onEdit?: () => void;
  onDiscard?: () => void;
  pending?: boolean;
  error?: Error | null;
}) => {
  const { t } = useTranslation('tms');
  const [open, setOpen] = useState(false);
  const dirty = useRef(false);
  const confirmDiscard = useConfirmDiscard();

  const close = () => {
    if (dirty.current) onDiscard?.();

    dirty.current = false;
    setOpen(false);
  };

  const show = async (next: boolean) => {
    if (pending) return;

    if (next) setOpen(true);
    else if (!dirty.current || (await confirmDiscard())) close();
  };

  return (
    <PanelField
      label={t(label)}
      icon={icon}
      placeholder={value.length ? undefined : t('Same as Settings')}
    >
      <PopoverScoped scope={scope} open={open} onOpenChange={(next) => void show(next)}>
        <PanelFieldTrigger>{refundSummary(value, t)}</PanelFieldTrigger>
        <RecordTableInlineCell.Content className="w-auto">
          {open && (
            <RefundEditor
              value={value}
              onSave={onSave}
              pending={pending}
              error={error}
              onEdit={() => {
                if (!onEdit) return;

                dirty.current = true;
                onEdit();
              }}
              onClose={close}
            />
          )}
        </RecordTableInlineCell.Content>
      </PopoverScoped>
    </PanelField>
  );
};
