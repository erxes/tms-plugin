import { teamMembers } from '~/lib/teamMembers.ts';
import { memberQueries } from '@erxes/core-contract/client';
import { IconCalendar, IconNotes, IconUserCircle } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, MemberLink, PanelFormRow, SelectMember } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { CardForm } from '~/components/SaveForm.tsx';
import { text } from '~/lib/form.ts';
import { day } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Commitment } from './CommitmentFields.tsx';

type FollowUp = Commitment['followUps'][number];

const REASONS = {
  awaiting_confirmation: 'Waiting for supplier confirmation',
  partly_confirmed: 'Part of the quantity still needs confirmation',
  reconfirmation_required: 'Supplier reconfirmation needed',
  required_service: 'Required service still blocks readiness',
  cancellation_deadline: 'Supplier cancellation deadline',
} as const;

const STATES = {
  scheduled: { title: 'Scheduled follow-up', variant: 'muted' },
  due_soon: { title: 'Follow-up due soon', variant: 'warning' },
  overdue: { title: 'Follow-up overdue', variant: 'destructive' },
  resolved: { title: 'Follow-up resolved', variant: 'success' },
} as const;

interface Editor {
  action: 'schedule' | 'resolve';
  reviewed: FollowUp;
  commitmentVersion: number;
}

const EditFollowUp = ({ id, editor, close }: { id: string; editor: Editor; close: () => void }) => {
  const { t } = useTranslation('tms');
  const { action, reviewed, commitmentVersion } = editor;
  const [assignee, setAssignee] = useState(reviewed.assigneeUserId);

  const save = useMutation(
    orpc.supplierCommitments.updateFollowUp.mutationOptions(
      useAfterChange(
        [orpc.supplierCommitments.key(), orpc.operations.key(), orpc.tasks.key()],
        close,
      ),
    ),
  );

  return (
    <CardForm
      pending={save.isPending}
      error={save.error}
      onCancel={close}
      submit={action === 'schedule' ? t('Save follow-up') : t('Resolve follow-up')}
      save={(form) => {
        if (save.isPending || !reviewed.condition) return;

        const note = text(form, 'note');

        const input = {
          id,
          kind: reviewed.kind,
          expectedVersion: reviewed.version,
          expectedCondition: reviewed.condition,
          expectedCommitmentVersion: commitmentVersion,
          note: note || undefined,
        };

        save.mutate(
          action === 'schedule'
            ? { ...input, action, day: text(form, 'day'), assigneeUserId: assignee }
            : { ...input, action },
        );
      }}
    >
      {action === 'schedule' ? (
        <FormGroup title={t('Basic information')}>
          <FormInput
            icon={IconCalendar}
            label={t('Next follow-up date')}
            name="day"
            type="date"
            defaultValue={reviewed.day}
            required
          />
          <PanelFormRow label={t('Assignee')} icon={IconUserCircle}>
            <SelectMember.Field
              value={assignee}
              onValueChange={setAssignee}
              members={teamMembers}
              noneLabel={t('No one')}
              placeholder={t('Pick a member')}
            />
          </PanelFormRow>
        </FormGroup>
      ) : (
        <p className="text-sm">
          {t('Resolving a follow-up does not confirm the supplier or change departure readiness.')}
        </p>
      )}
      <FormTextarea icon={IconNotes} label={t('Record a follow-up note')} name="note" />
    </CardForm>
  );
};

const FollowUpItem = ({
  row,
  followUp,
  manage,
}: {
  row: Commitment;
  followUp: FollowUp;
  manage: boolean;
}) => {
  const { t } = useTranslation('tms');
  const [editor, setEditor] = useState<Editor | null>(null);
  const { reason, state, assigneeUserId, notes } = followUp;
  const status = STATES[state];

  const open = (action: Editor['action']) =>
    setEditor({
      action,
      reviewed: followUp,
      commitmentVersion: row.version,
    });

  return (
    <li className="grid min-w-0 gap-2 rounded-md border p-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        <Badge variant={status.variant}>{t(status.title)}</Badge>
        {reason && <span>{t(REASONS[reason])}</span>}
        <time dateTime={followUp.day}>{day(followUp.day)}</time>
        {assigneeUserId && <MemberLink memberId={assigneeUserId} members={memberQueries} />}
      </div>
      {notes && <p className="text-sm whitespace-pre-wrap wrap-anywhere">{notes}</p>}
      {manage &&
        reason &&
        (editor ? (
          <EditFollowUp id={row.id} editor={editor} close={() => setEditor(null)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => open('schedule')}>
              {state === 'resolved' ? t('Schedule another follow-up') : t('Record follow-up')}
            </Button>
            {state !== 'resolved' && (
              <Button type="button" size="sm" variant="ghost" onClick={() => open('resolve')}>
                {t('Resolve follow-up')}
              </Button>
            )}
          </div>
        ))}
    </li>
  );
};

export const CommitmentFollowUps = ({ row, manage }: { row: Commitment; manage: boolean }) => {
  const { t } = useTranslation('tms');

  if (!row.followUps.length) return null;

  return (
    <div className="grid gap-1">
      <h4 className="text-sm font-medium">{t('Supplier follow-ups')}</h4>
      <ul className="grid gap-2">
        {row.followUps.map((followUp) => (
          <FollowUpItem key={followUp.kind} row={row} followUp={followUp} manage={manage} />
        ))}
      </ul>
    </div>
  );
};
