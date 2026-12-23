import { teamMembers } from '~/lib/teamMembers.ts';
import { memberQueries } from '@erxes/core-contract/client';
import {
  IconAlertCircle,
  IconCalendar,
  IconCategory,
  IconChecklist,
  IconPlus,
  IconUserCircle,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, MemberLink, PanelFormRow, PanelSection, SelectMember } from 'erxes-ui';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { FormCheck } from '~/components/CheckFields.tsx';
import { FormDateTime } from '~/components/DateFields.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { checked, optionalInstant, text } from '~/lib/form.ts';
import { day, dateTime, label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf, TASK_KINDS } from '~/lib/options.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Task = Outputs['tasks']['list'][number];

const keys = [orpc.tasks.key(), orpc.operations.key()];

const TaskButtons = ({ task }: { task: Task }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange(keys);
  const update = useMutation(orpc.tasks.update.mutationOptions(after));
  const remove = useMutation(orpc.tasks.remove.mutationOptions(after));
  const pending = update.isPending || remove.isPending;

  return (
    <div className="flex gap-1">
      {task.status === 'completed' ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => update.mutate({ id: task.id, status: 'pending' })}
        >
          {t('Reopen')}
        </Button>
      ) : (
        <>
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => update.mutate({ id: task.id, status: 'completed' })}
          >
            {t('Done')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              update.mutate({
                id: task.id,
                status: task.status === 'blocked' ? 'in_progress' : 'blocked',
              })
            }
          >
            {task.status === 'blocked' ? t('Unblock') : t('Blocked')}
          </Button>
        </>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => remove.mutate({ id: task.id })}
      >
        {t('Remove')}
      </Button>
    </div>
  );
};

const Assignee = ({ task }: { task: Task }) => {
  const { t } = useTranslation('tms');
  const update = useMutation(orpc.tasks.update.mutationOptions(useAfterChange(keys)));

  return (
    <SelectMember.InlineCell
      scope={`tms.task.${task.id}.assignee`}
      value={task.assigneeUserId}
      members={teamMembers}
      noneLabel={t('No one')}
      aria-label={t('Assignee')}
      onValueChange={(assigneeUserId) => {
        if (assigneeUserId !== task.assigneeUserId) update.mutate({ id: task.id, assigneeUserId });
      }}
    />
  );
};

const OPEN: readonly string[] = ['pending', 'in_progress', 'blocked'];

const isOverdue = (task: Task) =>
  task.dueAt !== null && OPEN.includes(task.status) && new Date(task.dueAt).getTime() < Date.now();

const Due = ({ task }: { task: Task }) => {
  const { t } = useTranslation('tms');

  if (task.followUpDay) return day(task.followUpDay);

  if (!task.dueAt) return null;

  return isOverdue(task) ? (
    <span className="font-medium text-destructive">
      {t('{{at}} · overdue', { at: dateTime(task.dueAt) })}
    </span>
  ) : (
    dateTime(task.dueAt)
  );
};

const columnsFor = (
  manage: boolean,
  translate: ReturnType<typeof useTranslation<'tms'>>['t'],
): Column<Task>[] => [
  {
    header: 'Task',
    cell: (row) =>
      row.supplierCommitmentId ? (
        <Link
          className="break-words underline"
          to={`${detailPath(DEPARTURE)(row.departureId)}?tab=readiness&commitment=${encodeURIComponent(row.supplierCommitmentId)}`}
        >
          {row.followUpKind === 'confirmation'
            ? translate('Supplier confirmation follow-up')
            : translate('Supplier cancellation deadline')}
        </Link>
      ) : row.required ? (
        `${row.title} *`
      ) : (
        row.title
      ),
  },
  { header: 'Kind', cell: (row) => label(row.kind) },
  {
    header: 'Assignee',
    cell: (row) =>
      manage && !row.supplierCommitmentId ? (
        <Assignee task={row} />
      ) : (
        row.assigneeUserId && <MemberLink memberId={row.assigneeUserId} members={memberQueries} />
      ),
  },
  { header: 'Due', cell: (row) => <Due task={row} /> },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  ...(manage
    ? [
        {
          header: 'Actions',
          cell: (row: Task) => (row.supplierCommitmentId ? null : <TaskButtons task={row} />),
        },
      ]
    : []),
];

const NewTask = ({ departure, onDone }: { departure: Departure; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const create = useMutation(orpc.tasks.create.mutationOptions(useAfterChange(keys, onDone)));
  const [assignee, setAssignee] = useState<string | null>(null);

  const save = (form: FormData) => {
    create.mutate({
      departureId: departure.id,
      title: text(form, 'title'),
      kind: oneOf(TASK_KINDS, text(form, 'kind')),
      required: checked(form, 'required'),
      dueAt: optionalInstant(form, 'dueAt'),
      assigneeUserId: assignee,
    });
  };

  return (
    <PanelSection title={t('New task')}>
      <SaveForm
        save={save}
        error={create.error}
        pending={create.isPending}
        submit={t('Add task')}
        onCancel={onDone}
      >
        <FormGroup title={t('Basic information')}>
          <FormInput icon={IconChecklist} label={t('Task')} name="title" required />
          <FormSelect
            icon={IconCategory}
            label={t('Kind')}
            name="kind"
            options={TASK_KINDS}
            defaultValue="preparation"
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
          <FormDateTime icon={IconCalendar} label={t('Due')} name="dueAt" />
          <FormCheck
            icon={IconAlertCircle}
            label={t('Required')}
            name="required"
            hint={t('Blocks the departure until done.')}
          />
        </FormGroup>
      </SaveForm>
    </PanelSection>
  );
};

/** The departure's tasks; required ones (*) block readiness until done. */
export const Tasks = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.operation.manage');
  const tasks = useQuery(orpc.tasks.list.queryOptions({ input: { departureId: departure.id } }));
  const checklist = useMutation(orpc.tasks.addChecklist.mutationOptions(useAfterChange(keys)));
  const [adding, setAdding] = useState(false);

  if (adding) return <NewTask departure={departure} onDone={() => setAdding(false)} />;

  return (
    <Section
      title={t('Tasks')}
      actions={
        manage && (
          <>
            <Button
              variant="outline"
              disabled={checklist.isPending}
              onClick={() => checklist.mutate({ departureId: departure.id })}
            >
              {t('Add readiness checklist')}
            </Button>
            <Button variant="outline" onClick={() => setAdding(true)}>
              <IconPlus />
              {t('Add task')}
            </Button>
          </>
        )
      }
    >
      <DataList
        rows={tasks.data ?? []}
        rowKey={(row) => row.id}
        columns={columnsFor(manage, t)}
        pending={tasks.isPending}
        error={tasks.error}
        empty={t('No tasks yet')}
      />
    </Section>
  );
};
