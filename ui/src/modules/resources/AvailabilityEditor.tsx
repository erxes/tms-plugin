import { IconCalendarEvent, IconCategory, IconNotes } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { oneOf } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import {
  AVAILABILITY_KINDS,
  OPEN_STATUSES,
  type Unavailability,
  useAvailabilityLabels,
} from './AvailabilityLabels.tsx';

const keys = [orpc.resourceUnavailability.key(), orpc.assignments.key(), orpc.operations.key()];

interface EditorProps {
  resourceId: string;
  timezone: string;
  row?: Unavailability;
  done: () => void;
}

export const AvailabilityEditor = ({ resourceId, timezone, row, done }: EditorProps) => {
  const { t } = useTranslation('tms');
  const { kinds, statuses } = useAvailabilityLabels();
  const after = useAfterChange(keys, done);
  const create = useMutation(orpc.resourceUnavailability.create.mutationOptions(after));
  const update = useMutation(orpc.resourceUnavailability.update.mutationOptions(after));

  return (
    <SaveForm
      error={create.error ?? update.error}
      pending={create.isPending || update.isPending}
      onCancel={done}
      save={(form) => {
        const fields = {
          startsLocal: text(form, 'startsLocal'),
          endsLocal: text(form, 'endsLocal'),
          kind: oneOf(AVAILABILITY_KINDS, text(form, 'kind')) ?? 'other',
          status: oneOf(OPEN_STATUSES, text(form, 'status')) ?? 'active',
          description: text(form, 'description'),
        };

        if (row) update.mutate({ id: row.id, expectedVersion: row.version, ...fields });
        else create.mutate({ resourceId, ...fields });
      }}
    >
      <FormGroup title={t('Dates')}>
        <p className="text-sm text-muted-foreground">
          {t('Times are shown in {{timezone}}.', { timezone })}
        </p>
        <FormInput
          icon={IconCalendarEvent}
          label={t('From')}
          name="startsLocal"
          type="datetime-local"
          defaultValue={row?.startsLocal}
          required
        />
        <FormInput
          icon={IconCalendarEvent}
          label={t('Until')}
          name="endsLocal"
          type="datetime-local"
          defaultValue={row?.endsLocal}
          required
        />
      </FormGroup>
      <FormGroup title={t('Unavailability')}>
        <FormSelect
          icon={IconCategory}
          label={t('Kind')}
          name="kind"
          defaultValue={row?.kind ?? 'other'}
          options={AVAILABILITY_KINDS}
          names={kinds}
        />
        <FormSelect
          icon={IconCategory}
          label={t('Status')}
          name="status"
          defaultValue={oneOf(OPEN_STATUSES, row?.status ?? '') ?? 'active'}
          options={OPEN_STATUSES}
          names={statuses}
        />
        <p className="text-sm text-muted-foreground">
          {t(
            'Use Pending resolution for a period with an existing assignment. Advisory periods do not block assignments or readiness.',
          )}
        </p>
        <FormTextarea
          icon={IconNotes}
          label={t('Description')}
          name="description"
          maxLength={5000}
          rows={2}
          defaultValue={row?.description}
        />
      </FormGroup>
    </SaveForm>
  );
};

export type AvailabilityAction = 'activate' | 'cancel' | 'resolve';

const STATUS = { activate: 'active', cancel: 'cancelled', resolve: 'resolved' } as const;

export const AvailabilityActionForm = ({
  row,
  action,
  done,
}: {
  row: Unavailability;
  action: AvailabilityAction;
  done: () => void;
}) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.resourceUnavailability.update.mutationOptions(useAfterChange(keys, done)),
  );

  const copy = {
    activate: {
      label: t('Activate unavailability'),
      message: t('Activate after resolving each existing assignment conflict.'),
    },
    cancel: {
      label: t('Confirm cancellation'),
      message: t('Cancel this period to release the time and retain its history.'),
    },
    resolve: {
      label: t('Confirm resolution'),
      message: t('Mark this period resolved to release the time and retain its history.'),
    },
  }[action];

  return (
    <SaveForm
      submit={copy.label}
      error={update.error}
      pending={update.isPending}
      onCancel={done}
      save={() =>
        update.mutate({ id: row.id, expectedVersion: row.version, status: STATUS[action] })
      }
    >
      <p className="text-sm">{copy.message}</p>
    </SaveForm>
  );
};
