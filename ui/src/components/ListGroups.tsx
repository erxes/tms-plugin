import { RecordList } from 'erxes-ui';
import { useChannel } from '@/channels/useChannel.ts';
import { label } from '~/lib/format.ts';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import { PLUGIN } from '~/orpc.ts';
import type { ListSpec } from './ListPage.tsx';
import { RecordRowMenu } from './RecordRowMenu.tsx';
import { StatusBadge } from './StatusBadge.tsx';

/** The start of a list's row: its record's menu. */
export const ListRowMenu = <T extends { id: string }, P extends string, S extends string>({
  spec,
  row,
}: {
  spec: ListSpec<T, P, S>;
  row: T;
}) =>
  spec.menu?.(row) ?? (
    <RecordRowMenu recordType={spec.recordType} id={row.id} status={spec.status(row)} />
  );

/** The list display: the rows under each status. */
export const ListGroups = <T extends { id: string }, P extends string, S extends string>({
  spec,
  rows,
}: {
  spec: ListSpec<T, P, S>;
  rows: T[];
}) => {
  const { openRecord } = useRecordNavigation();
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
      <RecordList
        selectable={false}
        groups={groups}
        rowId={(row) => row.id}
        rowLabel={spec.rowName}
        renderRow={(row) => (
          <div className="flex min-w-0 items-center gap-3 text-sm">
            <div className="size-8 shrink-0">
              <ListRowMenu spec={spec} row={row} />
            </div>
            <button
              type="button"
              className="truncate font-medium hover:underline"
              onClick={() => openRecord(spec.recordType, row.id)}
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
