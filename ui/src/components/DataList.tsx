import { Button, Table } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from './Page.tsx';

/** Define columns at module level: cells are rendered, not components made each render. */
export interface Column<T> {
  /** English text, translated here. */
  header: string;
  cell: (row: T) => ReactNode;
  /** `end` for amounts and counts, so their digits line up on the right. */
  align?: 'end';
}

/** An infinite query's next page, which `more` loads. */
interface More {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
}

/**
 * A plain table of rows; `empty` shows instead when there are none, once they have loaded
 * (`pending`) without an `error`. With `more`, a button under it loads the next page.
 */
export const DataList = <T,>({
  columns,
  rows,
  rowKey,
  empty,
  pending = false,
  error,
  more,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty: string;
  pending?: boolean;
  error?: { message: string } | null;
  more?: More;
}) => {
  const { t } = useTranslation('tms');

  if (error) return <ErrorText error={error} />;

  return rows.length ? (
    <div className="grid grid-cols-1">
      <div className="overflow-x-auto rounded-lg border">
        <Table className="table-auto">
          <Table.Header>
            <Table.Row>
              {columns.map((column) => (
                <Table.Head
                  key={column.header}
                  className={column.align === 'end' ? 'text-right' : undefined}
                >
                  {t(column.header)}
                </Table.Head>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row) => (
              <Table.Row key={rowKey(row)}>
                {columns.map((column) => (
                  <Table.Cell key={column.header}>
                    <span
                      className={
                        column.align === 'end'
                          ? 'flex items-center justify-end gap-1.5 px-2 text-sm tabular-nums'
                          : 'flex items-center gap-1.5 px-2 text-sm'
                      }
                    >
                      {column.cell(row)}
                    </span>
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </div>
      {more?.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 justify-self-center"
          disabled={more.isFetchingNextPage}
          onClick={() => void more.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
    </div>
  ) : (
    <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
      {pending ? t('Loading…') : empty}
    </p>
  );
};
