import { memberQueries } from '@erxes/core-contract/client';
import { type Icon, IconExternalLink, IconUserCircle } from '@tabler/icons-react';
import {
  Combobox,
  Command,
  MemberInline,
  Popover,
  RecordTable,
  type RecordTableColumnDef,
  RecordTableInlineCell,
  useOpenRecord,
} from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecordType } from '~/lib/records.ts';

const Head = ({ icon, label }: { icon: Icon; label: string }) => {
  const { t } = useTranslation('tms');

  return <RecordTable.InlineHead icon={icon} label={t(label)} />;
};

/**
 * A plain column. Amounts and counts pass `align: 'end'`, so their digits line up on the right,
 * as PMS's and eCommerce's lists show them.
 */
export const column = <T extends { id: string }>(
  id: string,
  label: string,
  icon: Icon,
  render: (row: T) => ReactNode,
  size = 160,
  align?: 'end',
): RecordTableColumnDef<T> => ({
  id,
  size,
  header: () => <Head icon={icon} label={label} />,
  cell: ({ row }) => {
    const value = render(row.original);

    return (
      <RecordTableInlineCell className={align === 'end' ? 'justify-end' : undefined}>
        {typeof value === 'string' || typeof value === 'number' ? (
          <span className={align === 'end' ? 'truncate tabular-nums' : 'truncate'}>{value}</span>
        ) : (
          value
        )}
      </RecordTableInlineCell>
    );
  },
});

const MoreCell = ({ recordType, id }: { recordType: RecordType; id: string }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();

  return (
    <Popover>
      <Popover.Trigger
        render={<RecordTable.MoreButton aria-label={t('Actions')} className="h-full w-full" />}
      />
      <Combobox.Content>
        <Command shouldFilter={false}>
          <Command.List>
            <Command.Item
              value="open"
              onSelect={() => open({ contentType: recordType, contentId: id })}
            >
              <IconExternalLink />
              {t('Open record')}
            </Command.Item>
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};

/**
 * A list's first, pinned column, as core's lists have it: the column picker in its head, each
 * row's menu in its cell.
 */
export const moreColumn = <T extends { id: string }>(
  recordType: RecordType,
): RecordTableColumnDef<T> => ({
  id: 'more',
  size: 33,
  header: () => <RecordTable.ColumnSelector />,
  cell: ({ row }) => <MoreCell recordType={recordType} id={row.original.id} />,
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
  /** The record the name opens, when the row belongs to another one (a quotation's enquiry). */
  recordId: (row: T) => string = (row) => row.id,
): RecordTableColumnDef<T> => ({
  id: 'name',
  size,
  header: () => <Head icon={icon} label={label} />,
  cell: ({ row }) => (
    <Name recordType={recordType} id={recordId(row.original)}>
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
