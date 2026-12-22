import { cn, RecordList, Skeleton, Table, useMediaQuery } from 'erxes-ui';
import { Fragment, type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { type More, MoreOnScroll } from './MoreOnScroll.tsx';
import { useRowChecks } from './RowChecks.tsx';
import { ErrorText } from './Page.tsx';

/** Define columns at module level: cells are rendered, not components made each render. */
export interface Column<T> {
  /** English text, translated here. */
  header: string;
  cell: (row: T) => ReactNode;
  /** `end` for amounts and counts, so their digits line up on the right. */
  align?: 'end';
}

const blank = (value: ReactNode) =>
  value === null || value === undefined || value === '' || value === false;

interface Rows<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
}

/**
 * Each row as a card of heading and value: on a phone, every column shows without scrolling.
 * A column with nothing to say for the row is left out of its card.
 */
const Cards = <T,>({ columns, rows, rowKey }: Rows<T>) => {
  const { t } = useTranslation('tms');
  const checks = useRowChecks(rows.map(rowKey));

  return (
    <div className="grid gap-2">
      {checks.labelled}
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            className={cn(
              'flex items-start gap-2 rounded-lg border p-3',
              checks.has(rowKey(row)) && 'bg-primary/10',
            )}
          >
            {checks.row(rowKey(row))}
            <dl className="grid min-w-0 flex-1 grid-cols-field gap-x-3 gap-y-1.5 text-sm">
              {columns.map((column) => {
                const value = column.cell(row);

                return blank(value) ? null : (
                  <Fragment key={column.header}>
                    <dt className="text-muted-foreground">{t(column.header)}</dt>
                    <dd className="flex min-w-0 flex-wrap items-center gap-1.5 break-words">
                      {value}
                    </dd>
                  </Fragment>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
};

const DesktopRows = <T,>({ columns, rows, rowKey }: Rows<T>) => {
  const { t } = useTranslation('tms');
  const checks = useRowChecks(rows.map(rowKey));

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table className="table-auto">
        <Table.Header>
          <Table.Row>
            <Table.Head className="sticky left-0 z-1 w-8">{checks.all}</Table.Head>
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
            <Table.Row
              key={rowKey(row)}
              data-state={checks.has(rowKey(row)) ? 'selected' : undefined}
            >
              <Table.Cell pinned className="left-0" inset="box">
                {checks.row(rowKey(row))}
              </Table.Cell>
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
  );
};

/**
 * A plain table of rows, or a card per row on a narrow screen; `empty` shows instead when there
 * are none, once they have loaded (`pending`) without an `error`. With `more`, scrolling to its
 * end loads the next page.
 */
export const DataList = <T,>({
  columns,
  rows,
  rowKey,
  empty,
  pending = false,
  error,
  more,
}: Rows<T> & {
  empty: string;
  pending?: boolean;
  error?: { message: string } | null;
  more?: More;
}) => {
  const { t } = useTranslation('tms');
  const listId = useId();
  const wide = useMediaQuery('(min-width: 768px)');

  if (error) return <ErrorText error={error} />;

  return rows.length ? (
    <div className="grid grid-cols-1">
      <RecordList.Provider listId={listId}>
        {wide ? (
          <DesktopRows columns={columns} rows={rows} rowKey={rowKey} />
        ) : (
          <Cards columns={columns} rows={rows} rowKey={rowKey} />
        )}
      </RecordList.Provider>
      {more && (
        <MoreOnScroll more={more}>
          <div className="flex flex-col gap-2 pt-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        </MoreOnScroll>
      )}
    </div>
  ) : (
    <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
      {pending ? t('Loading…') : empty}
    </p>
  );
};
