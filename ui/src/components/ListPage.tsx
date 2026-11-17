import { contactSearchQueries, memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconPlus } from '@tabler/icons-react';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import {
  Button,
  DisplayMenu,
  Empty,
  ListFilter,
  ListFilterEmpty,
  oneOf,
  RecordList,
  RecordTable,
  type RecordTableColumnDef,
  type TListFilterField,
  type TRecordTableSort,
  useListDisplay,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { createParser, useQueryState } from 'nuqs';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type Action, useAccess } from '~/lib/access.tsx';
import { label } from '~/lib/format.ts';
import type { RecordType } from '~/lib/records.ts';
import { PLUGIN } from '~/orpc.ts';
import { MoreOnScroll } from './MoreOnScroll.tsx';
import { ErrorText, Page } from './Page.tsx';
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

export const useListInput = <S extends string>(sortable: readonly S[]) => {
  const params = useListFilterParams();
  const [sort] = useListSort();
  const by = oneOf(sortable, sort?.by ?? null);
  const sorted = sort && by ? { by, direction: sort.direction } : undefined;

  return {
    input: (cursor: string | undefined) => ({ cursor, ...params, sort: sorted }),
    initialPageParam: undefined,
    getNextPageParam: (page: { nextCursor: string | null }) => page.nextCursor ?? undefined,
  };
};

const DISPLAYS = ['table', 'list'] as const;

export interface ListSpec<T extends { id: string }, P extends string, S extends string = string> {
  name: string;
  recordType: RecordType;
  icon: Icon;
  title: string;
  allLabel: string;
  newLabel: string;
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

  const groups = spec.statuses
    .map((status) => ({
      id: status,
      label: label(status),
      icon: <StatusBadge status={status} />,
      rows: rows.filter((row) => spec.status(row) === status),
    }))
    .filter((group) => group.rows.length);

  return (
    <RecordList.Provider listId={`${PLUGIN}-${spec.name}`}>
      <RecordList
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

const Rows = <T extends { id: string }, P extends string, S extends string>({
  spec,
  rows,
  query,
}: {
  spec: ListSpec<T, P, S>;
  rows: T[];
  query: UseInfiniteQueryResult<InfiniteData<Paged<T>>>;
}) => {
  const [display] = useListDisplay(`${PLUGIN}-${spec.name}`, DISPLAYS);
  const [sort, setSort] = useListSort();

  if (display === 'list') {
    return query.isPending ? (
      <RecordList.Skeleton />
    ) : (
      <>
        <Groups spec={spec} rows={rows} />
        <MoreOnScroll query={query} />
      </>
    );
  }

  return (
    <RecordTable.Provider
      columns={spec.columns}
      data={rows}
      stickyColumns={['name']}
      tableId={`${PLUGIN}_${spec.name}`}
      className="m-3"
      sort={sort}
      sortable={spec.sortable}
      onSortChange={(next) => void setSort(next)}
    >
      <RecordTable.CursorProvider dataLength={rows.length} hasNextPage={query.hasNextPage}>
        <RecordTable>
          <RecordTable.Header />
          <RecordTable.Body>
            {query.isPending ? <RecordTable.RowSkeleton rows={8} /> : <RecordTable.RowList />}
            <RecordTable.CursorForwardSkeleton handleFetchMore={() => void query.fetchNextPage()} />
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.CursorProvider>
    </RecordTable.Provider>
  );
};

export const ListPage = <T extends { id: string }, P extends string, S extends string>({
  spec,
  query,
}: {
  spec: ListSpec<T, P, S>;
  query: UseInfiniteQueryResult<InfiniteData<Paged<T>>>;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { openNew } = useOpenRecord();
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const recordType = `${PLUGIN}:${spec.name}` as const;
  const canAdd = can(spec.permission);

  const add = canAdd && (
    <Button onClick={() => openNew(spec.recordType)}>
      <IconPlus />
      {t(spec.newLabel)}
    </Button>
  );

  return (
    <Page
      icon={spec.icon}
      crumbs={[{ label: t(spec.title) }]}
      actions={add}
      bar={
        <ViewBar recordType={recordType} allLabel={t(spec.allLabel)}>
          <ListFilter
            id={`${PLUGIN}-${spec.name}`}
            recordType={recordType}
            fields={spec.fields.map((field) => ({
              ...field,
              label: t(field.label),
              options: field.options?.map((value) => ({ value, label: label(value) })),
            }))}
            members={memberQueries}
            contacts={contactSearchQueries}
            totalCount={query.isPending ? undefined : rows.length}
            totalCapped={query.hasNextPage}
          >
            <DisplayMenu list={`${PLUGIN}-${spec.name}`} displays={DISPLAYS} />
          </ListFilter>
        </ViewBar>
      }
    >
      <ErrorText error={query.error} />
      {!query.error && <Rows spec={spec} rows={rows} query={query} />}
      {!query.isPending && !query.error && !rows.length && (
        <ListFilterEmpty
          records={t(spec.records)}
          fallback={
            <Empty className="absolute inset-x-0 top-1/3">
              <Empty.Header>
                <Empty.Media variant="icon">
                  <spec.icon />
                </Empty.Media>
                <Empty.Title>{t(spec.emptyTitle)}</Empty.Title>
                <Empty.Description>{t(spec.emptyText)}</Empty.Description>
              </Empty.Header>
              {add}
            </Empty>
          }
        />
      )}
    </Page>
  );
};
