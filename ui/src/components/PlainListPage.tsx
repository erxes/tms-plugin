import { type Icon, IconSearch } from '@tabler/icons-react';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { Empty, InputGroup, oneOf, type RecordTableColumnDef } from 'erxes-ui';
import { parseAsString, parseAsStringLiteral, useQueryState } from 'nuqs';
import { useDeferredValue, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { label } from '~/lib/format.ts';
import { rowsOf } from '~/lib/paging.ts';
import { PLUGIN } from '~/orpc.ts';
import { CursorTable } from './CursorTable.tsx';
import { useListSort } from './ListPage.tsx';
import { ListQueryError } from './ListQueryError.tsx';
import { Page } from './Page.tsx';

interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}

/** The status and search in the address, for a plain list's query; search waits for typing. */
export const usePlainListParams = <S extends string, K extends string>(
  statuses: readonly S[],
  sortable: readonly K[],
) => {
  const [status, setStatus] = useQueryState('status', parseAsStringLiteral(statuses));
  const [search, setSearch] = useQueryState('q', parseAsString.withDefault(''));
  const [sort, setSort] = useListSort();
  const typed = useDeferredValue(search);
  const by = oneOf(sortable, sort?.by ?? null);

  return {
    status,
    search,
    sort,
    sortable,
    setStatus,
    setSearch,
    setSort,
    input: {
      status: status ?? undefined,
      search: typed || undefined,
      sort: sort && by ? { by, direction: sort.direction } : undefined,
    },
  };
};

type Params<S extends string, K extends string> = ReturnType<typeof usePlainListParams<S, K>>;

/** The list's status choice and search. */
const Bar = <S extends string, K extends string>({
  allLabel,
  statuses,
  params,
}: {
  allLabel: string;
  statuses: readonly S[];
  params: Params<S, K>;
}) => {
  const { t } = useTranslation('tms');
  const ids = { status: useId(), search: useId() };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <label htmlFor={ids.status} className="sr-only">
        {t('Status')}
      </label>
      <select
        id={ids.status}
        className="h-8 rounded-md border bg-background px-2 text-sm"
        value={params.status ?? ''}
        onChange={(event) =>
          void params.setStatus(statuses.find((one) => one === event.target.value) ?? null)
        }
      >
        <option value="">{t(allLabel)}</option>
        {statuses.map((status) => (
          <option key={status} value={status}>
            {label(status)}
          </option>
        ))}
      </select>
      <InputGroup className="w-64 max-w-full">
        <InputGroup.Addon>
          <IconSearch />
        </InputGroup.Addon>
        <InputGroup.Input
          id={ids.search}
          type="search"
          aria-label={t('Search')}
          placeholder={t('Search')}
          value={params.search}
          onChange={(event) => void params.setSearch(event.target.value || null)}
        />
      </InputGroup>
    </div>
  );
};

/**
 * A list of rows that belong to another record (an enquiry's quotations, a departure's waitlist):
 * every organisation's rows by status and search, each opening the record it belongs to. Records
 * of their own use `ListPage`, with core's views and filters.
 */
export const PlainListPage = <T extends { id: string }, S extends string, K extends string>({
  name,
  icon: PageIcon,
  title,
  allLabel,
  statuses,
  params,
  columns,
  query,
  emptyText,
}: {
  name: string;
  icon: Icon;
  title: string;
  allLabel: string;
  statuses: readonly S[];
  params: Params<S, K>;
  columns: RecordTableColumnDef<T>[];
  query: UseInfiniteQueryResult<InfiniteData<Paged<T>>>;
  emptyText: string;
}) => {
  const { t } = useTranslation('tms');
  const rows = rowsOf(query.data);

  return (
    <Page
      icon={PageIcon}
      crumbs={[{ label: t(title) }]}
      bodyClassName="flex flex-col overflow-hidden"
      bar={<Bar allLabel={allLabel} statuses={statuses} params={params} />}
    >
      {(!query.error || query.isFetchNextPageError) && (
        <CursorTable
          tableId={`${PLUGIN}_${name}`}
          columns={columns}
          rows={rows}
          pending={query.isPending}
          more={query}
          failed={Boolean(query.error)}
          sorting={{
            sort: params.sort,
            sortable: params.sortable,
            onSortChange: (next) => void params.setSort(next),
          }}
        />
      )}
      <ListQueryError query={query} />
      {!query.isPending && !query.error && !rows.length && (
        <Empty className="pointer-events-none absolute inset-x-0 top-10 bottom-0 justify-center">
          <Empty.Header>
            <Empty.Media variant="icon">
              <PageIcon />
            </Empty.Media>
            <Empty.Title>{t('Nothing here yet')}</Empty.Title>
            <Empty.Description className="max-w-80">{t(emptyText)}</Empty.Description>
          </Empty.Header>
        </Empty>
      )}
    </Page>
  );
};
