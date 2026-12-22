import { contactSearchQueries, memberQueries } from '@erxes/core-contract/client';
import { useChannel } from '@/channels/useChannel.ts';
import { type Icon, IconPlus } from '@tabler/icons-react';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import {
  Button,
  type Crumb,
  DisplayMenu,
  ListFilter,
  oneOf,
  RecordList,
  type RecordTableColumnDef,
  type TListDisplayOption,
  type TListFilterField,
  type TRecordTableSort,
  useListDisplay,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { createParser, useQueryState } from 'nuqs';
import { type ComponentType, type ReactNode, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { type Action, useAccess } from '~/lib/access.tsx';
import { label } from '~/lib/format.ts';
import { useListFilter } from '~/lib/listFilter.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import type { RecordType } from '~/lib/records.ts';
import { PLUGIN } from '~/orpc.ts';
import { SelectRows } from './RowChecks.tsx';
import { CursorTable } from './CursorTable.tsx';
import { MoreOnScroll } from './MoreOnScroll.tsx';
import { moreColumn } from './Columns.tsx';
import { ListEmpty } from './ListEmpty.tsx';
import { ListQueryError } from './ListQueryError.tsx';
import { Page } from './Page.tsx';
import { StatusBadge } from './StatusBadge.tsx';

export interface ListField<P extends string> {
  path: P;
  label: string;
  type: TListFilterField['type'];
  icon?: Icon;
  options?: readonly string[];
}

interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}

const sortParser = createParser<TRecordTableSort>({
  parse: (value) => {
    const [by, direction] = value.split('.');
    const way = oneOf(['asc', 'desc'] as const, direction ?? null);

    return by && way ? { by, direction: way } : null;
  },
  serialize: (sort) => `${sort.by}.${sort.direction}`,
  eq: (a, b) => a.by === b.by && a.direction === b.direction,
});

const useListSort = () => useQueryState('sort', sortParser);

/** The list's search, filters and sort from the URL, for a list API's input. */
const useListParams = <S extends string>({
  sortable,
  fields,
}: {
  sortable: readonly S[];
  fields: readonly { path: string }[];
}) => {
  const params = useListFilter(fields);
  const [sort] = useListSort();
  const by = oneOf(sortable, sort?.by ?? null);
  const sorted = sort && by ? { by, direction: sort.direction } : undefined;

  return { ...params, sort: sorted };
};

export const useListInput = <S extends string>(spec: {
  sortable: readonly S[];
  fields: readonly { path: string }[];
}) => pagesOf(useListParams(spec));

export const useChannelListInput = <S extends string>(spec: {
  sortable: readonly S[];
  fields: readonly { path: string }[];
}) => {
  const [channel] = useChannel();

  return pagesOf({ ...useListParams(spec), channelId: channel ?? undefined });
};

type Displays = readonly ['table', 'list' | TListDisplayOption];

export interface ListSpec<T extends { id: string }, P extends string, S extends string = string> {
  name: string;
  recordType: RecordType;
  icon: Icon;
  title: string;
  allLabel: string;
  /** The New button's words; a list of records made elsewhere has none. */
  newLabel?: string;
  permission: Action;
  emptyTitle: string;
  emptyText: string;
  fields: ListField<P>[];
  columns: RecordTableColumnDef<T>[];
  sortable: readonly S[];
  records: string;
  status: (row: T) => string;
  statuses: readonly string[];
  rowName: (row: T) => string;
  summary: (row: T) => ReactNode;
}

const Groups = <T extends { id: string }, P extends string, S extends string>({
  spec,
  rows,
}: {
  spec: ListSpec<T, P, S>;
  rows: T[];
}) => {
  const { open } = useOpenRecord();
  const [channel] = useChannel();

  const groups = spec.statuses
    .map((status) => ({
      id: status,
      label: label(status),
      icon: <StatusBadge status={status} />,
      rows: rows.filter((row) => spec.status(row) === status),
    }))
    .filter((group) => group.rows.length);

  return (
    <RecordList.Provider key={channel} listId={`${PLUGIN}-${spec.name}`}>
      {rows.length > 0 && (
        <div className="border-b px-4 py-2">
          <SelectRows rows={rows} />
        </div>
      )}
      <RecordList
        className="[&_span:has(>[role=checkbox])]:opacity-100"
        groups={groups}
        rowId={(row) => row.id}
        rowLabel={spec.rowName}
        renderRow={(row) => (
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <button
              type="button"
              className="truncate font-medium hover:underline"
              onClick={() => open({ contentType: spec.recordType, contentId: row.id })}
            >
              {spec.rowName(row)}
            </button>
            <span className="truncate text-muted-foreground">{spec.summary(row)}</span>
          </div>
        )}
      />
    </RecordList.Provider>
  );
};

/** A list's actions on its ticked rows: a `SelectionBar` inside the table, which reads the ticks. */
type Bulk<T> = ComponentType<{ rows: T[] }>;

const Rows = <T extends { id: string }, P extends string, S extends string>({
  spec,
  rows,
  query,
  grouped,
  bulk: Bulk,
}: {
  spec: ListSpec<T, P, S>;
  rows: T[];
  grouped: boolean;
  query: UseInfiniteQueryResult<InfiniteData<Paged<T>>>;
  bulk?: Bulk<T>;
}) => {
  const [sort, setSort] = useListSort();

  const columns = useMemo(
    () => [moreColumn<T>(spec.recordType), ...spec.columns],
    [spec.recordType, spec.columns],
  );

  if (grouped) {
    return (
      <div className="min-h-0 flex-1 overflow-auto">
        {query.isPending ? (
          <RecordList.Skeleton />
        ) : (
          <>
            <Groups spec={spec} rows={rows} />
            {!query.error && <MoreOnScroll more={query} />}
          </>
        )}
      </div>
    );
  }

  return (
    <CursorTable
      tableId={`${PLUGIN}_${spec.name}`}
      columns={columns}
      rows={rows}
      pending={query.isPending}
      more={query}
      failed={Boolean(query.error)}
      sorting={{ sort, sortable: spec.sortable, onSortChange: (next) => void setSort(next) }}
      sticky={[
        'more',
        ...(spec.columns.some((column) => column.id === 'picture') ? ['picture'] : []),
        'name',
      ]}
      className="m-3 tms-list-table"
    >
      {Bulk && <Bulk rows={rows} />}
    </CursorTable>
  );
};

interface ListBarProps {
  count?: number;
  capped?: boolean;
  controls?: ReactNode;
}

/** The saved views, the filter bar with the count, and the display menu. */
const Bar = <T extends { id: string }, P extends string, S extends string>({
  spec,
  count,
  capped,
  controls,
  displays,
}: ListBarProps & { spec: ListSpec<T, P, S>; displays: Displays }) => {
  const { t } = useTranslation('tms');

  return (
    <ViewBar recordType={spec.recordType} allLabel={t(spec.allLabel)}>
      <ListFilter
        id={`${PLUGIN}-${spec.name}`}
        recordType={spec.recordType}
        fields={spec.fields.map((field) => ({
          ...field,
          label: t(field.label),
          options: field.options?.map((value) => ({ value, label: label(value) })),
        }))}
        members={memberQueries}
        contacts={contactSearchQueries}
        totalCount={count}
        totalCapped={capped}
      >
        {controls}
        <DisplayMenu list={`${PLUGIN}-${spec.name}`} displays={displays} />
      </ListFilter>
    </ViewBar>
  );
};

/** Each display supplies its own results and controls to the same filter bar. */
export type ListLayout = (view: ListBarProps & { content: ReactNode }) => ReactNode;

export const ListPage = <T extends { id: string }, P extends string, S extends string>({
  spec,
  query,
  bulk,
  actions,
  parent,
  alternative,
}: {
  spec: ListSpec<T, P, S>;
  query: UseInfiniteQueryResult<InfiniteData<Paged<T>>>;
  bulk?: Bulk<T>;
  actions?: ReactNode;
  alternative?: TListDisplayOption & { render: (layout: ListLayout) => ReactNode };
  /** The page the list sits under, such as Settings, first in the breadcrumbs. */
  parent?: Crumb;
}) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { openNew } = useOpenRecord();
  const rows = rowsOf(query.data);

  const displays: Displays = ['table', alternative ?? 'list'];
  const [display] = useListDisplay(`${PLUGIN}-${spec.name}`, displays);

  const add = spec.newLabel && !readOnly && can(spec.permission) && (
    <Button onClick={() => openNew(spec.recordType)}>
      <IconPlus />
      {t(spec.newLabel)}
    </Button>
  );

  const layout: ListLayout = ({ content, ...bar }) => (
    <Page
      icon={spec.icon}
      crumbs={[...(parent ? [parent] : []), { label: t(spec.title) }]}
      bodyClassName="flex flex-col overflow-hidden"
      actions={
        actions ? (
          <>
            {actions}
            {add}
          </>
        ) : (
          add
        )
      }
      bar={<Bar spec={spec} displays={displays} {...bar} />}
    >
      {content}
    </Page>
  );

  if (alternative && display === alternative.key) return alternative.render(layout);

  return layout({
    count: query.isPending ? undefined : rows.length,
    capped: query.hasNextPage,
    content: (
      <>
        {(!query.error || query.isFetchNextPageError) && (
          <Rows grouped={display === 'list'} spec={spec} rows={rows} query={query} bulk={bulk} />
        )}
        <ListQueryError query={query} />
        {!query.isPending && !query.error && !rows.length && <ListEmpty spec={spec} add={add} />}
      </>
    ),
  });
};
