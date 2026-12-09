import { RecordTable, type RecordTableColumnDef, type TRecordTableSort } from 'erxes-ui';
import type { ReactNode } from 'react';
import type { More } from './MoreOnScroll.tsx';

/** Sorting by a column header, for a table that sorts. */
interface Sorting {
  sort: TRecordTableSort | null;
  sortable: readonly string[];
  onSortChange: (next: TRecordTableSort | null) => void;
}

/**
 * Core's record table over an infinite query's rows: the `sticky` columns (the name) stay put, and
 * scrolling to the end loads the next page, as core's customer table does, until a page `failed`.
 * `children` go inside the table's provider, such as a bar for the ticked rows.
 */
export const CursorTable = <T extends { id: string }>({
  tableId,
  columns,
  rows,
  pending,
  more,
  failed = false,
  sorting,
  sticky = ['name'],
  className = 'm-3',
  children,
}: {
  tableId: string;
  columns: RecordTableColumnDef<T>[];
  rows: T[];
  pending: boolean;
  more: More;
  failed?: boolean;
  sorting?: Sorting;
  sticky?: string[];
  className?: string;
  children?: ReactNode;
}) => (
  <RecordTable.Provider
    columns={columns}
    data={rows}
    stickyColumns={sticky}
    tableId={tableId}
    className={className}
    {...sorting}
  >
    <RecordTable.CursorProvider dataLength={rows.length} hasNextPage={more.hasNextPage && !failed}>
      <RecordTable>
        <RecordTable.Header />
        <RecordTable.Body>
          {pending ? <RecordTable.RowSkeleton rows={8} /> : <RecordTable.RowList />}
          <RecordTable.CursorForwardSkeleton handleFetchMore={() => void more.fetchNextPage()} />
        </RecordTable.Body>
      </RecordTable>
    </RecordTable.CursorProvider>
    {children}
  </RecordTable.Provider>
);
