import {
  IconBuilding,
  IconBuildingStore,
  IconCategory,
  IconCircleCheck,
  IconLetterCase,
  IconMapPin,
  IconStar,
  IconUser,
} from '@tabler/icons-react';
import type { FilterPaths, SortKeys } from '@tms/api';
import { useInfiniteQuery } from '@tanstack/react-query';
import { column, nameColumn } from '~/components/Columns.tsx';
import { ContactName } from '~/components/ContactName.tsx';
import { type ListField, ListPage, type ListSpec, useListInput } from '~/components/ListPage.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Supplier } from '~/lib/api.ts';
import { SUPPLIER_STATUSES } from '~/lib/options.ts';
import { SUPPLIER } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const contact = (row: Supplier) => [row.contactName, row.phone].filter(Boolean).join(' · ');

const COLUMNS = [
  nameColumn<Supplier>('Name', IconLetterCase, SUPPLIER, (row) => row.name, 220),
  column(
    'company',
    'Company',
    IconBuilding,
    (row: Supplier) => <ContactName kind="company" id={row.companyId} name="" />,
    200,
  ),
  column('type', 'Type', IconCategory, (row: Supplier) => row.type, 140),
  column('area', 'Area', IconMapPin, (row: Supplier) => row.serviceArea, 160),
  column('contact', 'Contact', IconUser, contact, 200),
  column('rating', 'Rating', IconStar, (row: Supplier) => '★'.repeat(row.rating ?? 0), 100),
  column('status', 'Status', IconCircleCheck, (row: Supplier) => (
    <StatusBadge status={row.status} />
  )),
];

const FIELDS: ListField<FilterPaths['suppliers']>[] = [
  { path: 'subject.name', label: 'Name', type: 'text', icon: IconLetterCase },
  { path: 'subject.type', label: 'Type', type: 'text', icon: IconCategory },
  {
    path: 'subject.status',
    label: 'Status',
    type: 'select',
    icon: IconCircleCheck,
    options: SUPPLIER_STATUSES,
  },
  { path: 'subject.serviceArea', label: 'Area', type: 'text', icon: IconMapPin },
  { path: 'subject.companyId', label: 'Company', type: 'company' },
  { path: 'subject.contactName', label: 'Contact', type: 'text', icon: IconUser },
  { path: 'subject.rating', label: 'Rating', type: 'number', icon: IconStar },
];

const SPEC: ListSpec<Supplier, FilterPaths['suppliers'], SortKeys['suppliers']> = {
  name: 'supplier',
  recordType: SUPPLIER,
  icon: IconBuildingStore,
  title: 'Suppliers',
  allLabel: 'All suppliers',
  newLabel: 'New supplier',
  permission: 'tms.supplier.manage',
  emptyTitle: 'No suppliers yet',
  emptyText: 'Hotels, transport and other suppliers; only approved ones can be costed.',
  fields: FIELDS,
  sortable: ['name', 'type', 'area'],
  records: 'suppliers',
  columns: COLUMNS,
  status: (row) => row.status,
  statuses: SUPPLIER_STATUSES,
  rowName: (row) => row.name,
  summary: (row) => [row.type, row.serviceArea, contact(row)].filter(Boolean).join(' · '),
};

export const SuppliersPage = () => (
  <ListPage
    spec={SPEC}
    query={useInfiniteQuery(orpc.suppliers.list.infiniteOptions(useListInput(SPEC.sortable)))}
  />
);
