import { useMutation, useQuery } from '@tanstack/react-query';
import { IconBriefcase, IconPlus } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { Section } from '~/components/Page.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { ResourcePicker } from '~/components/RecordPickers.tsx';
import { RESOURCE } from '~/lib/records.ts';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime, label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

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
  {
    header: 'Resource',
    cell: (row) => (
      <RecordLink contentType={RESOURCE} contentId={row.resourceId}>
        {row.resourceName}
      </RecordLink>
    ),
  },
  { header: 'Type', cell: (row) => label(row.resourceType) },
  { header: 'Role', cell: (row) => row.role },
  { header: 'From', cell: (row) => dateTime(row.startsAt) },
  { header: 'Until', cell: (row) => dateTime(row.endsAt) },
];

const ACTIONS: Column<Assignment> = { header: 'Actions', cell: (row) => <Release row={row} /> };

const Assign = ({ departure, onDone }: { departure: Departure; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const assign = useMutation(orpc.assignments.assign.mutationOptions(useAfterChange(keys, onDone)));

  return (
    <PanelSection title={t('Assign')}>
      <SaveForm
        onCancel={onDone}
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
        <ResourcePicker name="resourceId" required />
        <FormInput
          icon={IconBriefcase}
          label={t('Role')}
          name="role"
          placeholder={t('Lead guide')}
        />
      </SaveForm>
    </PanelSection>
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

  const [adding, setAdding] = useState(false);

  if (adding) return <Assign departure={departure} onDone={() => setAdding(false)} />;

  return (
    <Section
      title={t('Team and vehicles')}
      actions={
        manage && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <IconPlus />
            {t('Assign')}
          </Button>
        )
      }
    >
      <DataList
        rows={assignments.data ?? []}
        rowKey={(row) => row.id}
        columns={manage ? [...COLUMNS, ACTIONS] : COLUMNS}
        pending={assignments.isPending}
        error={assignments.error}
        empty={t('Nobody assigned yet')}
      />
    </Section>
  );
};
