import {
  IconCalendarWeek,
  IconCategory,
  IconCircleCheck,
  IconCoins,
  IconLanguage,
  IconLetterCase,
  IconSparkles,
  IconUsers,
  IconUsersGroup,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { column, memberColumn, nameColumn } from '~/components/Columns.tsx';
import { type ListField, ListPage, type ListSpec, useListInput } from '~/components/ListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Resource } from '~/lib/api.ts';
import { label, money } from '~/lib/format.ts';
import { RESOURCE_STATUSES, RESOURCE_TYPES } from '~/lib/options.ts';
import { RESOURCE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const rate = (row: Resource) =>
  row.costRate != null && row.currency ? money(row.costRate, row.currency) : '';

const COLUMNS = [
  nameColumn<Resource>('Name', IconLetterCase, RESOURCE, (row) => row.name, 200),
  column('type', 'Type', IconCategory, (row: Resource) => label(row.type), 120),
  memberColumn('userId', 'Team member', (row: Resource) => row.userId),
  column('seats', 'Seats', IconUsers, (row: Resource) => row.capacity ?? '', 90, 'end'),
  column('languages', 'Languages', IconLanguage, (row: Resource) => row.languages.join(', ')),
  column('skills', 'Skills', IconSparkles, (row: Resource) => row.skills.join(', ')),
  column('rate', 'Day rate', IconCoins, rate, 130, 'end'),
  column('status', 'Status', IconCircleCheck, (row: Resource) => (
    <StatusBadge status={row.status} />
  )),
];

const FIELDS: ListField<FilterPaths['resources']>[] = [
  { path: 'subject.name', label: 'Name', type: 'text', icon: IconLetterCase },
  {
    path: 'subject.type',
    label: 'Type',
    type: 'select',
    icon: IconCategory,
    options: RESOURCE_TYPES,
  },
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: RESOURCE_STATUSES,
  },
  { path: 'subject.userId', label: 'Team member', type: 'member' },
  { path: 'subject.languages', label: 'Languages', type: 'text', icon: IconLanguage },
  { path: 'subject.skills', label: 'Skills', type: 'text', icon: IconSparkles },
  { path: 'subject.capacity', label: 'Seats', type: 'number', icon: IconUsers },
];

const SPEC: ListSpec<Resource, FilterPaths['resources'], SortKeys['resources']> = {
  name: 'resource',
  recordType: RESOURCE,
  icon: IconUsersGroup,
  title: 'Resources',
  allLabel: 'All resources',
  newLabel: 'New resource',
  permission: 'tms.resource.manage',
  emptyTitle: 'No resources yet',
  emptyText: 'Guides, drivers, vehicles and equipment that departures are staffed with.',
  fields: FIELDS,
  sortable: ['name', 'type', 'status'],
  records: 'resources',
  columns: COLUMNS,
  status: (row) => row.status,
  statuses: RESOURCE_STATUSES,
  rowName: (row) => row.name,
  summary: (row) => [label(row.type), row.languages.join(', ')].filter(Boolean).join(' · '),
};

export const ResourcesPage = () => {
  const { t } = useTranslation('tms');
  const query = useInfiniteQuery(orpc.resources.list.infiniteOptions(useListInput(SPEC)));

  return (
    <ListPage
      spec={SPEC}
      query={query}
      actions={
        <Link
          to="/tms/resources/schedule"
          aria-label={t('Weekly schedule')}
          className={buttonVariants({ variant: 'outline' })}
        >
          <IconCalendarWeek />
          <span className="hidden sm:inline">{t('Weekly schedule')}</span>
          <span className="sm:hidden">{t('Schedule')}</span>
        </Link>
      }
    />
  );
};
