import {
  IconCategory,
  IconCircleCheck,
  IconCoins,
  IconId,
  IconLanguage,
  IconNotes,
  IconSparkles,
  IconUsers,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PanelSection, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText } from '../components/Page.tsx';
import { Field, Loaded, PanelTitle, RecordLink, TabBody } from '../components/Panel.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs, Resource } from '../lib/api.ts';
import { dateTime, label, money } from '../lib/format.ts';
import { DEPARTURE } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { ResourceForm } from './ResourceForm.tsx';

const useResource = (id: string) => useQuery(orpc.resources.get.queryOptions({ input: { id } }));

export const ResourceTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useResource(contentId)} title={(resource) => resource.name} />
);

const Facts = ({ resource }: { resource: Resource }) => (
  <>
    <Field label="Type" icon={IconCategory}>
      {label(resource.type)}
    </Field>
    <Field label="Status" icon={IconCircleCheck}>
      <StatusBadge status={resource.status} />
    </Field>
    <Field label="Seats" icon={IconUsers}>
      {resource.capacity ?? ''}
    </Field>
    <Field label="License" icon={IconId}>
      {resource.license}
    </Field>
    <Field label="Skills" icon={IconSparkles}>
      {resource.skills.join(', ')}
    </Field>
    <Field label="Languages" icon={IconLanguage}>
      {resource.languages.join(', ')}
    </Field>
    <Field label="Day rate" icon={IconCoins}>
      {resource.costRate != null && resource.currency
        ? money(resource.costRate, resource.currency)
        : ''}
    </Field>
    <Field label="Notes" icon={IconNotes}>
      {resource.notes}
    </Field>
  </>
);

const ResourceBody = ({ resource }: { resource: Resource }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <PanelSection title={t('Resource')}>
      {can('tms.resource.manage') ? (
        <ResourceForm key={new Date(resource.updatedAt).getTime()} resource={resource} />
      ) : (
        <Facts resource={resource} />
      )}
    </PanelSection>
  );
};

export const ResourceDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useResource(contentId)}>
    {(resource) => <ResourceBody resource={resource} />}
  </Loaded>
);

type Assignment = Outputs['assignments']['list'][number];

const COLUMNS: Column<Assignment>[] = [
  {
    header: 'Departure',
    cell: (row) => (
      <RecordLink contentType={DEPARTURE} contentId={row.departureId}>
        {row.departureCode}
      </RecordLink>
    ),
  },
  { header: 'Role', cell: (row) => row.role },
  { header: 'From', cell: (row) => dateTime(row.startsAt) },
  { header: 'Until', cell: (row) => dateTime(row.endsAt) },
];

export const ResourceAssignments = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('tms');

  const assignments = useQuery(
    orpc.assignments.list.queryOptions({ input: { resourceId: contentId } }),
  );

  return (
    <TabBody>
      <ErrorText error={assignments.error} />
      <DataList
        rows={assignments.data ?? []}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        empty={assignments.isPending ? t('Loading…') : t('Not assigned to any departure')}
      />
    </TabBody>
  );
};
