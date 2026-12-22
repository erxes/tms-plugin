import { RecordTable, type RecordTableColumnDef, type TRecordTableSort } from 'erxes-ui';
import { type ReactNode, useMemo } from 'react';
import { useChannel } from '@/channels/useChannel.ts';
import { SelectionBar } from './SelectionBar.tsx';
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
 * `children` go inside the table's provider, such as a bar for the ticked rows. The table keeps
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
}) => {
  const { i18n } = useTranslation('tms');
  const [channel] = useChannel();
  const index = columns[0]?.id === 'more' ? 1 : 0;

  const selectable = useMemo(
    () => columns.toSpliced(index, 0, RecordTable.checkboxColumnOf<T>()),
    [columns, index],
  );

  return (
    <RecordTable.Provider
      key={JSON.stringify([tableId, i18n.language, channel])}
      columns={selectable}
      data={rows}
      stickyColumns={sticky.toSpliced(index, 0, 'checkbox')}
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
      {children ?? <SelectionBar rows={rows} />}
    </RecordTable.Provider>
  );
};
