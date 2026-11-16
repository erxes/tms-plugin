import { useQuery } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText } from '../components/Page.tsx';
import { Loaded, PanelTitle, RecordLink, TabBody } from '../components/Panel.tsx';
import type { Outputs, Resource } from '../lib/api.ts';
import { dateTime } from '../lib/format.ts';
import { DEPARTURE } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { ResourceDetails, ResourceFacts } from './ResourceFacts.tsx';

const useResource = (id: string) => useQuery(orpc.resources.get.queryOptions({ input: { id } }));

export const ResourceTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useResource(contentId)} title={(resource) => resource.name} />
);

const ResourceBody = ({ resource }: { resource: Resource }) => (
  <>
    <ResourceFacts resource={resource} />
    <ResourceDetails resource={resource} />
  </>
);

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
