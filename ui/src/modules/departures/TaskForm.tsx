import {
  IconAlertCircle,
  IconCalendar,
  IconCategory,
  IconChecklist,
  IconUserCircle,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelFormRow, SelectMember } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormCheck } from '~/components/CheckFields.tsx';
import { FormDateTime } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { checked, optionalInstant, text } from '~/lib/form.ts';
import { localInput } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { oneOf, TASK_KINDS } from '~/lib/options.ts';
import { teamMembers } from '~/lib/teamMembers.ts';
import { orpc } from '~/orpc.ts';

export type Task = Outputs['tasks']['list'][number];

/** What a change to a task refreshes: the list and the departure's readiness. */
export const taskKeys = [orpc.tasks.key(), orpc.operations.key()];

/** Adds a task to the departure, or changes one. */
export const TaskForm = ({
  departure,
  task,
  onDone,
}: {
  departure: Departure;
  task?: Task;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange(taskKeys, onDone);
  const create = useMutation(orpc.tasks.create.mutationOptions(after));
  const update = useMutation(orpc.tasks.update.mutationOptions(after));
  const { error, isPending } = task ? update : create;
  const [assignee, setAssignee] = useState(task?.assigneeUserId ?? null);

  const save = (form: FormData) => {
    const fields = {
      title: text(form, 'title'),
      kind: oneOf(TASK_KINDS, text(form, 'kind')),
      required: checked(form, 'required'),
      dueAt: optionalInstant(form, 'dueAt'),
      assigneeUserId: assignee,
    };

    if (task) update.mutate({ id: task.id, ...fields });
    else create.mutate({ departureId: departure.id, ...fields });
  };

  return (
    <FormSheet title={task ? t('Edit') : t('New task')} description={task?.title} onClose={onDone}>
      <SaveForm
        save={save}
        error={error}
        pending={isPending}
        submit={task ? t('Save') : t('Add task')}
        onCancel={onDone}
      >
        <FormGroup title={t('Basic information')}>
          <FormInput
            icon={IconChecklist}
            label={t('Task')}
            name="title"
            defaultValue={task?.title}
            required
          />
          <FormSelect
            icon={IconCategory}
            label={t('Kind')}
            name="kind"
            options={TASK_KINDS}
            defaultValue={task?.kind ?? 'preparation'}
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
          <FormDateTime
            icon={IconCalendar}
            label={t('Due')}
            name="dueAt"
            defaultValue={localInput(task?.dueAt ?? null)}
          />
          <FormCheck
            icon={IconAlertCircle}
            label={t('Required')}
            name="required"
            hint={t('Blocks the departure until done.')}
            defaultChecked={task?.required}
          />
        </FormGroup>
      </SaveForm>
    </FormSheet>
  );
};
