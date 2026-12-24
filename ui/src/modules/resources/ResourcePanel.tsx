import { RecordDetails } from '~/components/RecordDetails.tsx';
import { ResourceEdit } from './ResourceForm.tsx';
import { useQuery } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { MoreMenu } from '~/components/MoreMenu.tsx';
import { Loaded, PanelTitle, RecordLink, TabBody } from '~/components/Panel.tsx';
import type { Outputs, Resource } from '~/lib/api.ts';
import { useEditItem } from '~/lib/editRecord.ts';
import { dateTime } from '~/lib/format.ts';
import { DEPARTURE, RESOURCE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { ResourceDetails, ResourceFacts } from './ResourceFacts.tsx';

const useResource = (id: string) => useQuery(orpc.resources.get.queryOptions({ input: { id } }));

export const ResourceTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useResource(contentId)}
    title={(resource) => resource.name}
    status={(resource) => resource.status}
  />
);

const ResourceBody = ({ resource }: { resource: Resource }) => {
  const { t } = useTranslation('tms');

  return (
    <RecordDetails
      key={resource.id}
      title={t('Basic information')}
      record={{ type: RESOURCE, id: resource.id }}
      renderEdit={(done) => <ResourceEdit resource={resource} done={done} />}
    >
      <ResourceFacts resource={resource} />
      <ResourceDetails resource={resource} />
    </RecordDetails>
  );
};

export const ResourceDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useResource(contentId)}>
    {(resource) => <ResourceBody resource={resource} />}
  </Loaded>
);

const ResourceMenu = ({ resource }: { resource: Resource }) => (
  <MoreMenu items={[useEditItem(RESOURCE, resource.id)]} />
);

export const ResourceActions = ({ contentId }: TRecordSlotProps) => {
  const resource = useResource(contentId).data;

  return resource ? <ResourceMenu resource={resource} /> : null;
};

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
      <DataList
        rows={assignments.data ?? []}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        pending={assignments.isPending}
        error={assignments.error}
        empty={t('Not assigned to any departure')}
      />
    </TabBody>
  );
};
