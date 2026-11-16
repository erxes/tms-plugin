import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure, Outputs } from '../lib/api.ts';
import { checked, optionalInstant, text } from '../lib/form.ts';
import { dateTime, label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { oneOf, TASK_KINDS } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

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

const COLUMNS: Column<Task>[] = [
  { header: 'Task', cell: (row) => (row.required ? `${row.title} *` : row.title) },
  { header: 'Kind', cell: (row) => label(row.kind) },
  { header: 'Due', cell: (row) => (row.dueAt ? dateTime(row.dueAt) : '') },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

const ACTIONS: Column<Task> = { header: 'Actions', cell: (row) => <TaskButtons task={row} /> };

const NewTask = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const create = useMutation(orpc.tasks.create.mutationOptions(useAfterChange(keys)));

  const save = (form: FormData) => {
    create.mutate({
      departureId: departure.id,
      title: text(form, 'title'),
      kind: oneOf(TASK_KINDS, text(form, 'kind')),
      required: checked(form, 'required'),
      dueAt: optionalInstant(form, 'dueAt'),
    });
  };

  return (
    <SaveForm save={save} error={create.error} pending={create.isPending} submit={t('Add task')}>
      <div className="grid gap-3 md:grid-cols-3">
        <FormInput label={t('Task')} name="title" required />
        <FormSelect label={t('Kind')} name="kind" options={TASK_KINDS} defaultValue="preparation" />
        <FormInput label={t('Due')} name="dueAt" type="datetime-local" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="required" />
        {t('Required before the departure is ready')}
      </label>
    </SaveForm>
  );
};

/** The departure's tasks; required ones (*) block readiness until done. */
export const Tasks = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const manage = can('tms.operation.manage');
  const tasks = useQuery(orpc.tasks.list.queryOptions({ input: { departureId: departure.id } }));
  const checklist = useMutation(orpc.tasks.addChecklist.mutationOptions(useAfterChange(keys)));

  return (
    <Section
      title={t('Tasks')}
      actions={
        manage && (
          <Button
            variant="outline"
            disabled={checklist.isPending}
            onClick={() => checklist.mutate({ departureId: departure.id })}
          >
            {t('Add standard checklist')}
          </Button>
        )
      }
    >
      <ErrorText error={tasks.error} />
      <DataList
        rows={tasks.data ?? []}
        rowKey={(row) => row.id}
        columns={manage ? [...COLUMNS, ACTIONS] : COLUMNS}
        empty={tasks.isPending ? t('Loading…') : t('No tasks yet')}
      />
      {manage && <NewTask departure={departure} />}
    </Section>
  );
};
