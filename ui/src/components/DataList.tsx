import { Table } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from './Page.tsx';

/** Define columns at module level: cells are rendered, not components made each render. */
export interface Column<T> {
  /** English text, translated here. */
  header: string;
  cell: (row: T) => ReactNode;
}

/**
 * A plain table of rows; `empty` shows instead when there are none, once they have loaded
 * (`pending`) without an `error`.
 */
export const DataList = <T,>({
  columns,
  rows,
  rowKey,
  empty,
  pending = false,
  error,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty: string;
  pending?: boolean;
  error?: { message: string } | null;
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
                <Table.Head key={column.header}>{t(column.header)}</Table.Head>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row) => (
              <Table.Row key={rowKey(row)}>
                {columns.map((column) => (
                  <Table.Cell key={column.header}>
                    <span className="flex items-center gap-1.5 px-2 text-sm">
                      {column.cell(row)}
                    </span>
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </div>
    </div>
  ) : (
    <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
      {pending ? t('Loading…') : empty}
    </p>
  );
};
