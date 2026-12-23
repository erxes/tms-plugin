import {
  IconCalendarEvent,
  IconCalendarWeek,
  IconChecklist,
  IconCircleCheck,
  IconHash,
  IconMap2,
  IconUsers,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  type ListField,
  ListPage,
  type ListSpec,
  useChannelListInput,
} from '~/components/ListPage.tsx';
import type { DepartureListed } from '~/lib/api.ts';
import { DEPARTURE_STATUSES } from '~/lib/options.ts';
import { DEPARTURE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { DEPARTURE_TABLE, departureSummary } from './columns.tsx';
import { useTranslation } from 'react-i18next';
import { DepartureCalendar } from './DepartureCalendar.tsx';
import { DepartureBulk } from './DepartureBulk.tsx';

const FIELDS: ListField<FilterPaths['departures']>[] = [
  { path: 'subject.code', label: 'Departure', type: 'text', icon: IconHash },
  { path: 'subject.tourName', label: 'Tour', type: 'text', icon: IconMap2 },
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: DEPARTURE_STATUSES,
  },
  { path: 'subject.startDate', label: 'Starts', type: 'date', icon: IconCalendarEvent },
  { path: 'subject.endDate', label: 'Ends', type: 'date', icon: IconCalendarEvent },
  { path: 'subject.capacity', label: 'Seats', type: 'number', icon: IconUsers },
  { path: 'subject.ready', label: 'Ready', type: 'boolean', icon: IconChecklist },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const SPEC: ListSpec<DepartureListed, FilterPaths['departures'], SortKeys['departures']> = {
  name: 'departure',
  recordType: DEPARTURE,
  icon: IconCalendarEvent,
  title: 'Departures',
  allLabel: 'All departures',
  newLabel: 'New departure',
  permission: 'tms.departure.manage',
  emptyTitle: 'No departures yet',
  emptyText: 'Each departure is one run of a tour on its dates, with its own seats.',
  fields: FIELDS,
  sortable: ['name', 'startDate', 'endDate'],
  records: 'departures',
  columns: DEPARTURE_TABLE,
  status: (row) => row.status,
  statuses: DEPARTURE_STATUSES,
  rowName: (row) => row.code,
  summary: departureSummary,
};

export const DeparturesPage = () => {
  const { t } = useTranslation('tms');

  return (
    <ListPage
      spec={SPEC}
      query={useInfiniteQuery(orpc.departures.list.infiniteOptions(useChannelListInput(SPEC)))}
      bulk={DepartureBulk}
      alternative={{
        key: 'calendar',
        label: t('Calendar'),
        icon: IconCalendarWeek,
        render: (layout) => <DepartureCalendar fields={FIELDS} layout={layout} />,
      }}
    />
  );
};
