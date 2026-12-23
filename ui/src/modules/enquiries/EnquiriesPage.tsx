import {
  IconCalendar,
  IconCircleCheck,
  IconHash,
  IconMapPin,
  IconMessageQuestion,
  IconPlaneArrival,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import {
  type ListField,
  ListPage,
  type ListSpec,
  useChannelListInput,
} from '~/components/ListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { day, label } from '~/lib/format.ts';
import { ENQUIRY_STATUSES, TOUR_MARKETS } from '~/lib/options.ts';
import { ENQUIRY } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Enquiry = Outputs['enquiries']['list']['items'][number];

/** `12 Jun – 15 Jun`, `from 12 Jun`, or nothing yet. */
export const travelDates = (enquiry: Enquiry) => {
  if (!enquiry.travelFrom) return '';

  const from = day(enquiry.travelFrom);

  return enquiry.travelUntil ? `${from} – ${day(enquiry.travelUntil)}` : from;
};

/** `2 + 1 + 0`: adults, children and infants. */
export const travellers = (enquiry: Pick<Enquiry, 'adults' | 'children' | 'infants'>) =>
  `${enquiry.adults} + ${enquiry.children} + ${enquiry.infants}`;

export const enquiryTitle = (enquiry: Enquiry) =>
  [`E-${enquiry.number}`, enquiry.contactName].filter(Boolean).join(' · ');

const COLUMNS = [
  nameColumn<Enquiry>('Enquiry', IconHash, ENQUIRY, enquiryTitle, 220),
  column('market', 'Market', IconPlaneArrival, (row: Enquiry) => label(row.market), 130),
  column('destinations', 'Destinations', IconMapPin, (row: Enquiry) => row.destinations.join(', ')),
  column('travelFrom', 'Travel dates', IconCalendar, travelDates, 170),
  column('travellers', 'Travellers', IconUsers, (row: Enquiry) => travellers(row), 110),
  column('status', 'Status', IconCircleCheck, (row: Enquiry) => (
    <StatusBadge status={row.status} />
  )),
  memberColumn('assignedTo', 'Assigned to', (row: Enquiry) => row.assignedTo),
];

const FIELDS: ListField<FilterPaths['enquiries']>[] = [
  { path: 'subject.number', label: 'Number', type: 'number', icon: IconHash },
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: ENQUIRY_STATUSES,
  },
  {
    path: 'subject.market',
    label: 'Market',
    type: 'select',
    icon: IconPlaneArrival,
    options: TOUR_MARKETS,
  },
  { path: 'subject.contactName', label: 'Customer', type: 'text', icon: IconUser },
  { path: 'subject.destinations', label: 'Destinations', type: 'text', icon: IconMapPin },
  { path: 'subject.travelFrom', label: 'Travel dates', type: 'date', icon: IconCalendar },
  { path: 'subject.assignedTo', label: 'Assigned to', type: 'member' },
  { path: 'subject.createdAt', label: 'Added', type: 'date', icon: IconCalendar },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const SPEC: ListSpec<Enquiry, FilterPaths['enquiries'], SortKeys['enquiries']> = {
  name: 'enquiry',
  recordType: ENQUIRY,
  icon: IconMessageQuestion,
  title: 'Enquiries',
  allLabel: 'All enquiries',
  newLabel: 'New enquiry',
  permission: 'tms.enquiry.manage',
  emptyTitle: 'No enquiries yet',
  emptyText:
    'An enquiry is a request for a tailor-made or private trip, from first contact to booking.',
  fields: FIELDS,
  sortable: ['number', 'travelFrom', 'status'],
  records: 'enquiries',
  columns: COLUMNS,
  status: (row) => row.status,
  statuses: ENQUIRY_STATUSES,
  rowName: enquiryTitle,
  summary: (row) => [row.destinations.join(', '), travelDates(row)].filter(Boolean).join(' · '),
};

export const EnquiriesPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.enquiries.list.infiniteOptions(useChannelListInput(SPEC)))}
  />
);
