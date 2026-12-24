import { useMutation, useQuery } from '@tanstack/react-query';
import { IconPlus, IconUserMinus } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ErrorText, Section } from '~/components/Page.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { RESOURCE } from '~/lib/records.ts';
import { useAccess } from '~/lib/access.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { day, label, scheduledTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { AssignResource } from './AssignResource.tsx';

type Assignment = Outputs['assignments']['list'][number];

const keys = [
  orpc.assignments.key(),
  orpc.operations.key(),
  orpc.resourceUnavailability.conflicts.key(),
];

const AssignmentMenu = ({ row }: { row: Assignment }) => {
  const { t } = useTranslation('tms');
  const run = useMutation(orpc.assignments.release.mutationOptions(useAfterChange(keys)));

  return (
    <RowMenu
      items={[
        {
          label: t('Release'),
          icon: IconUserMinus,
          shown: true,
          run: () => run.mutate({ id: row.id }),
          destructive: true,
        },
      ]}
    />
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
  { header: 'From', cell: (row) => scheduledTime(row.startsLocal) },
  { header: 'Until', cell: (row) => scheduledTime(row.endsLocal) },
];

const menuOf = (row: Assignment) => <AssignmentMenu row={row} />;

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

  const summary = useQuery(
    orpc.assignments.departureSummary.queryOptions({ input: { departureId: departure.id } }),
  );

  const timezone = summary.data?.timezone;

  const [adding, setAdding] = useState(false);

  return (
    <Section
      title={t('Team and vehicles')}
      actions={
        manage &&
        timezone && (
          <Button variant="outline" onClick={() => setAdding(true)}>
            <IconPlus />
            {t('Assign')}
          </Button>
        )
      }
    >
      <p className="text-sm text-muted-foreground">
        {day(departure.startDate)} – {day(departure.endDate)} {timezone && `(${timezone})`}
      </p>
      {summary.data && (
        <p className="text-sm">
          {t('Confirmed passengers: {{count}}', { count: summary.data.confirmedPassengers })}
        </p>
      )}
      <ErrorText error={summary.error} />
      <DataList
        rows={assignments.data ?? []}
        rowKey={(row) => row.id}
        renderMenu={manage ? menuOf : undefined}
        columns={COLUMNS}
        pending={assignments.isPending}
        error={assignments.error}
        empty={t('Nobody assigned yet')}
      />
      {adding && manage && timezone && (
        <AssignResource departure={departure} timezone={timezone} onDone={() => setAdding(false)} />
      )}
    </Section>
  );
};
