import { cn, Skeleton, Table, useMediaQuery } from 'erxes-ui';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { type More, MoreOnScroll } from './MoreOnScroll.tsx';
import { ErrorText } from './Page.tsx';

/** Define columns at module level: cells are rendered, not components made each render. */
export interface Column<T> {
  /** English text, translated here. */
  header: string;
  cell: (row: T) => ReactNode;
  /** `end` for amounts and counts, so their digits line up on the right. */
  align?: 'end';
}

interface ListRows<T> {
  columns: Column<T>[];
  compact?: boolean;
  rows: T[];
  rowKey: (row: T) => string;
  /** The row's "…" menu (`RowMenu`), at its start. */
  renderMenu?: (row: T) => ReactNode;
}

const blank = (value: ReactNode) =>
  value === null || value === undefined || value === '' || value === false;

/** Only the columns some row has a value in, for a table most of whose columns are optional. */
export const usedColumns = <T,>(columns: Column<T>[], rows: T[]) =>
  columns.filter((column) => rows.some((row) => !blank(column.cell(row))));

/**
 * Each row as a card of heading and value: on a phone, every column shows without scrolling.
 * A column with nothing to say for the row is left out of its card.
 */
const Cards = <T,>({ columns, compact, rows, rowKey, renderMenu }: ListRows<T>) => {
  const { t } = useTranslation('tms');

  return (
    <ul className="flex flex-col gap-2">
      {rows.map((row) => (
        <li key={rowKey(row)} className="flex items-start gap-2 rounded-lg border p-3">
          {renderMenu && <div className="-mt-1.5 size-8 shrink-0">{renderMenu(row)}</div>}
          <dl
            className={cn(
              'grid min-w-0 flex-1 grid-cols-field gap-x-3',
              compact ? 'gap-y-1 text-xs' : 'gap-y-1.5 text-sm',
            )}
          >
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
  );
};

const DesktopTable = <T,>({ columns, compact, rows, rowKey, renderMenu }: ListRows<T>) => {
  const { t } = useTranslation('tms');

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table className="table-auto">
        <Table.Header>
          <Table.Row>
            {renderMenu && (
              <Table.Head className="w-12">
                <span className="sr-only">{t('Actions')}</span>
              </Table.Head>
            )}
            {columns.map((column) => (
              <Table.Head
                key={column.header}
                className={cn(compact && 'h-8', column.align === 'end' && 'text-right')}
              >
                {t(column.header)}
              </Table.Head>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {rows.map((row) => (
            <Table.Row key={rowKey(row)}>
              {renderMenu && (
                <Table.Cell>
                  <div className="size-8">{renderMenu(row)}</div>
                </Table.Cell>
              )}
              {columns.map((column) => (
                <Table.Cell
                  key={column.header}
                  text={compact ? 'sm' : 'default'}
                  numeric={column.align === 'end'}
                >
                  <span
                    className={cn(
                      'flex items-center gap-1.5 px-2',
                      column.align === 'end' && 'justify-end',
                    )}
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
  compact,
  rows,
  rowKey,
  renderMenu,
  empty,
  pending = false,
  error,
  more,
}: ListRows<T> & {
  empty: string;
  pending?: boolean;
  error?: { message: string } | null;
  more?: More;
}) => {
  const { t } = useTranslation('tms');
  const wide = useMediaQuery('(min-width: 768px)');

  if (error) return <ErrorText error={error} />;

  return rows.length ? (
    <div className="grid grid-cols-1">
      {wide ? (
        <DesktopTable
          compact={compact}
          columns={columns}
          rows={rows}
          rowKey={rowKey}
          renderMenu={renderMenu}
        />
      ) : (
        <Cards
          compact={compact}
          columns={columns}
          rows={rows}
          rowKey={rowKey}
          renderMenu={renderMenu}
        />
      )}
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
