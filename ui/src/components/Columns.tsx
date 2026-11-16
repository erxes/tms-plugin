import { memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconUserCircle } from '@tabler/icons-react';
import {
  MemberInline,
  RecordTable,
  type RecordTableColumnDef,
  RecordTableInlineCell,
  useOpenRecord,
} from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecordType } from '../lib/records.ts';

const Head = ({ icon, label }: { icon: Icon; label: string }) => {
  const { t } = useTranslation('tms');

  return <RecordTable.InlineHead icon={icon} label={t(label)} />;
};

export const column = <T extends { id: string }>(
  id: string,
  label: string,
  icon: Icon,
  render: (row: T) => ReactNode,
  size = 160,
): RecordTableColumnDef<T> => ({
  id,
  size,
  header: () => <Head icon={icon} label={label} />,
  cell: ({ row }) => {
    const value = render(row.original);

    return (
      <RecordTableInlineCell>
        {typeof value === 'string' || typeof value === 'number' ? (
          <span className="truncate">{value}</span>
        ) : (
          value
        )}
      </RecordTableInlineCell>
    );
  },
});

const Name = ({
  recordType,
  id,
  children,
}: {
  recordType: RecordType;
  id: string;
  children: string;
}) => {
  const { open } = useOpenRecord();

  return (
    <RecordTableInlineCell>
      <RecordTableInlineCell.Anchor
        onClick={() => open({ contentType: recordType, contentId: id })}
      >
        {children}
      </RecordTableInlineCell.Anchor>
    </RecordTableInlineCell>
  );
};

export const nameColumn = <T extends { id: string }>(
  label: string,
  icon: Icon,
  recordType: RecordType,
  name: (row: T) => string,
  size = 200,
): RecordTableColumnDef<T> => ({
  id: 'name',
  size,
  header: () => <Head icon={icon} label={label} />,
  cell: ({ row }) => (
    <Name recordType={recordType} id={row.original.id}>
      {name(row.original)}
    </Name>
  ),
});

export const memberColumn = <T extends { id: string }>(
  id: string,
  label: string,
  memberId: (row: T) => string | null,
): RecordTableColumnDef<T> =>
  column(
    id,
    label,
    IconUserCircle,
    (row) => <MemberInline memberId={memberId(row)} members={memberQueries} placeholder="" />,
    180,
  );
