import { IconPencil } from '@tabler/icons-react';
import { Button, useRecordPanel } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useChannelLink } from '@/channels/useChannel.ts';
import { PLUGIN } from '~/orpc.ts';
import { LIST_PATHS, type RecordType } from '~/lib/records.ts';
import { useTranslation } from 'react-i18next';
import { type Action, useAccess } from '~/lib/access.tsx';
import { MemberRow } from './Panel.tsx';

export const useCanEdit = (permission?: Action) => {
  const { can, readOnly } = useAccess();

  return !!permission && can(permission) && !readOnly;
};

/** Show saved values until the member opens the same form used to create this record. */
export const RecordDetails = ({
  title,
  permission,
  available = true,
  renderEdit,
  children,
  createdBy,
}: {
  title: string;
  children: ReactNode;
  createdBy?: string | null;
} & (
  | { permission: Action; available?: boolean; renderEdit: (done: () => void) => ReactNode }
  | { permission?: never; available?: never; renderEdit?: never }
)) => {
  const { t } = useTranslation('tms');
  const [editing, setEditing] = useState(false);
  const editable = useCanEdit(permission) && available;

  if (editing && editable && renderEdit) return renderEdit(() => setEditing(false));

  return (
    <div className="flex min-w-0 flex-col gap-3 p-3 break-words">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="px-1 text-xs text-muted-foreground">{title}</h3>
        {editable && (
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
            <IconPencil aria-hidden />
            {t('Edit')}
          </Button>
        )}
      </div>
      {children}
      {createdBy !== undefined && (
        <div className="border-t pt-2">
          <MemberRow label="Created by" memberId={createdBy} />
        </div>
      )}
    </div>
  );
};

/** After removal, return to the previous panel or the list on a standalone page. */
export const useDismissRecord = (list: RecordType) => {
  const panel = useRecordPanel();
  const navigate = useNavigate();
  const link = useChannelLink();

  return () => {
    if (panel) panel.dismiss();
    else void navigate(link(`/${PLUGIN}/${LIST_PATHS[list]}`), { replace: true });
  };
};
