import { teamMembers } from '~/lib/teamMembers.ts';
import { memberQueries } from '@erxes/core-contract/client';
import {
  IconCircleCheck,
  IconLock,
  IconLockOpen,
  IconPencil,
  IconPlus,
  IconRestore,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, MemberLink, SelectMember } from 'erxes-ui';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { day, dateTime, label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { DEPARTURE, detailPath } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { type Task, TaskForm, taskKeys as keys } from './TaskForm.tsx';

const TaskMenu = ({ task, onEdit }: { task: Task; onEdit: () => void }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange(keys);
  const update = useMutation(orpc.tasks.update.mutationOptions(after));
  const remove = useMutation(orpc.tasks.remove.mutationOptions(after));
  const done = task.status === 'completed';
  const blocked = task.status === 'blocked';

  return (
    <RowMenu
      items={[
        { label: t('Edit'), icon: IconPencil, shown: true, run: onEdit },
        {
          label: t('Done'),
          icon: IconCircleCheck,
          shown: !done,
          run: () => update.mutate({ id: task.id, status: 'completed' }),
        },
        {
          label: t('Reopen'),
          icon: IconRestore,
          shown: done,
          run: () => update.mutate({ id: task.id, status: 'pending' }),
        },
        {
          label: blocked ? t('Unblock') : t('Blocked'),
          icon: blocked ? IconLockOpen : IconLock,
          shown: !done,
          run: () => update.mutate({ id: task.id, status: blocked ? 'in_progress' : 'blocked' }),
        },
        {
          label: t('Remove'),
          icon: IconTrash,
          shown: true,
          run: () => remove.mutate({ id: task.id }),
          destructive: true,
        },
      ]}
    />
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
];

/** The departure's tasks; required ones (*) block readiness until done. */
export const Tasks = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.operation.manage');
  const tasks = useQuery(orpc.tasks.list.queryOptions({ input: { departureId: departure.id } }));
  const checklist = useMutation(orpc.tasks.addChecklist.mutationOptions(useAfterChange(keys)));
  const [form, setForm] = useState<Task | 'new' | null>(null);

  const menuOf = (row: Task) =>
    row.supplierCommitmentId ? null : <TaskMenu task={row} onEdit={() => setForm(row)} />;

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
            <Button variant="outline" onClick={() => setForm('new')}>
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
        renderMenu={manage ? menuOf : undefined}
        columns={columnsFor(manage, t)}
        pending={tasks.isPending}
        error={tasks.error}
        empty={t('No tasks yet')}
      />
      {form && (
        <TaskForm
          departure={departure}
          task={form === 'new' ? undefined : form}
          onDone={() => setForm(null)}
        />
      )}
    </Section>
  );
};
