import { useRecordPanel } from 'erxes-ui';
import type { ComponentProps, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useChannelLink } from '@/channels/useChannel.ts';
import { EDIT, useCanEditRecord } from '~/lib/editRecord.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { LIST_PATHS, type RecordType } from '~/lib/records.ts';
import { PLUGIN } from '~/orpc.ts';
import { MemberRow } from './Panel.tsx';

interface Editing {
  record: { type: RecordType; id: string; status?: string };
  /** The record's form, which Edit in its "…" menu opens. */
  renderEdit: (done: () => void) => ReactNode;
}

const Details = ({
  title,
  children,
  createdBy,
}: {
  title: string;
  children: ReactNode;
  createdBy?: string | null;
}) => (
  <div className="flex min-w-0 flex-col gap-3 p-3 break-words">
    <h3 className="flex min-h-7 items-center px-1 text-xs text-muted-foreground">{title}</h3>
    {children}
    {createdBy !== undefined && (
      <div className="border-t pt-2">
        <MemberRow label="Created by" memberId={createdBy} />
      </div>
    )}
  </div>
);

const EditableDetails = ({ record, renderEdit, children }: Editing & { children: ReactNode }) => {
  const { form, close } = usePanelForm(record.type, record.id);
  const editable = useCanEditRecord(record.type, record.status);

  return form === EDIT && editable ? renderEdit(close) : children;
};

/** Show saved values until the member picks Edit, then the same form used to create this record. */
export const RecordDetails = ({
  record,
  renderEdit,
  ...details
}: ComponentProps<typeof Details> & (Editing | { record?: never; renderEdit?: never })) =>
  record ? (
    <EditableDetails record={record} renderEdit={renderEdit}>
      <Details {...details} />
    </EditableDetails>
  ) : (
    <Details {...details} />
  );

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
