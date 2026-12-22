import { channelColumn } from '@/channels/ChannelScope.tsx';
import { IconCalendar, IconCircleCheck, IconMap2, IconNotes, IconTag } from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, memberColumn, nameColumn, pictureColumn } from '~/components/Columns.tsx';
import {
  type ListField,
  ListPage,
  type ListSpec,
  useChannelListInput,
} from '~/components/ListPage.tsx';
import { activeState, StatusBadge } from '~/components/StatusBadge.tsx';
import { useSettingsCrumb } from '@/settings/sections.ts';
import { CATEGORIES, DESTINATIONS, type Place, type PlaceKind } from './kinds.ts';
import { fileUrl } from '@/tours/pictures/upload.tsx';

type Paths = FilterPaths['destinations'];

const FIELDS: ListField<Paths>[] = [
  { path: 'subject.name', label: 'Name', type: 'text', icon: IconTag },
  { path: 'subject.tours', label: 'Tours', type: 'number', icon: IconMap2 },
  { path: 'subject.active', label: 'On', type: 'boolean', icon: IconCircleCheck },
  { path: 'subject.createdAt', label: 'Added', type: 'date', icon: IconCalendar },
  { path: 'subject.createdBy', label: 'Created by', type: 'member' },
];

const specOf = (kind: PlaceKind): ListSpec<Place, Paths, SortKeys['destinations']> => ({
  name: kind.name,
  recordType: kind.recordType,
  icon: kind.icon,
  title: kind.title,
  allLabel: kind.allLabel,
  newLabel: kind.newLabel,
  permission: 'tms.tour.manage',
  emptyTitle: kind.emptyTitle,
  emptyText: kind.emptyText,
  fields: FIELDS,
  sortable: ['name', 'tours', 'createdAt'],
  records: kind.records,
  columns: [
    pictureColumn<Place>(
      (row) => (row.imageId ? fileUrl(row.imageId) : null),
      (row) => row.name,
    ),
    nameColumn<Place>('Name', IconTag, kind.recordType, (row) => row.name, 200),
    channelColumn<Place>(),
    column('description', 'Description', IconNotes, (row: Place) => row.description, 280),
    column('tours', 'Tours', IconMap2, (row: Place) => row.tours, 100, 'end'),
    column(
      'status',
      'Status',
      IconCircleCheck,
      (row: Place) => <StatusBadge status={activeState(row)} />,
      120,
    ),
    memberColumn('createdBy', 'Created by', (row: Place) => row.createdBy),
  ],
  status: activeState,
  statuses: ['active', 'inactive'],
  rowName: (row) => row.name,
  summary: (row) => row.description,
});

const DESTINATION_SPEC = specOf(DESTINATIONS);

const CATEGORY_SPEC = specOf(CATEGORIES);

/** Where the organisation's tours go, each with a picture and words for its website. */
export const DestinationsPage = () => (
  <ListPage
    spec={DESTINATION_SPEC}
    parent={useSettingsCrumb()}
    query={useInfiniteQuery(
      DESTINATIONS.api.list.infiniteOptions(useChannelListInput(DESTINATION_SPEC)),
    )}
  />
);

/** How the organisation's tours are classed, each with a picture and words for its website. */
export const TourCategoriesPage = () => (
  <ListPage
    spec={CATEGORY_SPEC}
    parent={useSettingsCrumb()}
    query={useInfiniteQuery(
      CATEGORIES.api.list.infiniteOptions(useChannelListInput(CATEGORY_SPEC)),
    )}
  />
);
