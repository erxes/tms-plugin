import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSelect, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Departure, Outputs } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { dateTime, label } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

type Assignment = Outputs['assignments']['list'][number];

const keys = [orpc.assignments.key(), orpc.operations.key()];

const Release = ({ row }: { row: Assignment }) => {
  const { t } = useTranslation('tms');
  const release = useMutation(orpc.assignments.release.mutationOptions(useAfterChange(keys)));

  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={release.isPending}
      onClick={() => release.mutate({ id: row.id })}
    >
      {t('Release')}
    </Button>
  );
};

const COLUMNS: Column<Assignment>[] = [
  { header: 'Resource', cell: (row) => row.resourceName },
  { header: 'Type', cell: (row) => label(row.resourceType) },
  { header: 'Role', cell: (row) => row.role },
  { header: 'From', cell: (row) => dateTime(row.startsAt) },
  { header: 'Until', cell: (row) => dateTime(row.endsAt) },
];

const ACTIONS: Column<Assignment> = { header: 'Actions', cell: (row) => <Release row={row} /> };

const Assign = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const resources = useQuery(orpc.resources.list.queryOptions({ input: { status: 'active' } }));
  const assign = useMutation(orpc.assignments.assign.mutationOptions(useAfterChange(keys)));
  const options = resources.data ?? [];

  return (
    <SaveForm
      save={(form) =>
        assign.mutate({
          departureId: departure.id,
          resourceId: text(form, 'resourceId'),
          role: text(form, 'role'),
        })
      }
      error={assign.error}
      pending={assign.isPending}
      submit={t('Assign')}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <FormSelect
          label={t('Guide, driver or vehicle')}
          name="resourceId"
          required
          options={options.map((resource) => resource.id)}
          names={Object.fromEntries(
            options.map((resource) => [resource.id, `${resource.name} (${label(resource.type)})`]),
          )}
        />
        <FormInput label={t('Role')} name="role" placeholder={t('Lead guide')} />
      </div>
    </SaveForm>
  );
};

/** Who and what goes on the departure; double bookings are refused. */
export const Assignments = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  const manage =
    can('tms.resource.manage') &&
    departure.status !== 'completed' &&
    departure.status !== 'cancelled';

  const assignments = useQuery(
    orpc.assignments.list.queryOptions({ input: { departureId: departure.id } }),
  );

  return (
    <Section title={t('Team and vehicles')}>
      <ErrorText error={assignments.error} />
      <DataList
        rows={assignments.data ?? []}
        rowKey={(row) => row.id}
        columns={manage ? [...COLUMNS, ACTIONS] : COLUMNS}
        empty={assignments.isPending ? t('Loading…') : t('Nobody assigned yet')}
      />
      {manage && <Assign departure={departure} />}
    </Section>
  );
};
