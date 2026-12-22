import { RecordTable, type RecordTableColumnDef, type TRecordTableSort } from 'erxes-ui';
import { type ComponentType, useMemo } from 'react';
import { useChannel } from '@/channels/useChannel.ts';
import { useTranslation } from 'react-i18next';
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
 * `bulk` enables selection and renders its actions inside the table provider. The table keeps
 * rendered cells, so it starts afresh when the language changes, or dates and statuses stay in
 * the old one.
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
  bulk: Bulk,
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
  bulk?: ComponentType<{ rows: T[] }>;
}) => {
  const { i18n } = useTranslation('tms');
  const [channel] = useChannel();
  const index = columns[0]?.id === 'more' ? 1 : 0;

  const selectable = Boolean(Bulk);
  const hasRows = rows.length > 0;

  // Keep column widths and saved pinning stable while the table is empty or loading.
  const visibleColumns = useMemo(() => {
    if (!selectable) return columns;

    const checkbox = RecordTable.checkboxColumnOf<T>();

    if (!hasRows) checkbox.header = '';

    return columns.toSpliced(index, 0, checkbox);
  }, [columns, index, hasRows, selectable]);

  return (
    <RecordTable.Provider
      key={JSON.stringify([tableId, i18n.language, channel])}
      columns={visibleColumns}
      data={rows}
      stickyColumns={selectable ? sticky.toSpliced(index, 0, 'checkbox') : sticky}
      tableId={tableId}
      className={className}
      {...sorting}
    >
      <RecordTable.CursorProvider
        dataLength={rows.length}
        hasNextPage={more.hasNextPage && !failed}
      >
        <RecordTable>
          <RecordTable.Header />
          <RecordTable.Body>
            {pending ? <RecordTable.RowSkeleton rows={8} /> : <RecordTable.RowList />}
            <RecordTable.CursorForwardSkeleton handleFetchMore={() => void more.fetchNextPage()} />
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.CursorProvider>
      {Bulk && <Bulk rows={rows} />}
    </RecordTable.Provider>
  );
};
