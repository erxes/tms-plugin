import { memberQueries } from '@erxes/core-contract/client';
import {
  type Icon,
  IconExternalLink,
  IconLayoutList,
  IconPhoto,
  IconUserCircle,
} from '@tabler/icons-react';
import {
  Combobox,
  Command,
  MemberInline,
  Popover,
  RecordTable,
  type RecordTableColumnDef,
  RecordTableInlineCell,
} from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import { type RecordType, TOUR } from '~/lib/records.ts';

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
  const { openRecord, openBuilder } = useRecordNavigation();

  return (
    <Popover>
      <Popover.Trigger
        render={<RecordTable.MoreButton aria-label={t('Actions')} className="h-full w-full" />}
      />
      <Combobox.Content>
        <Command shouldFilter={false}>
          <Command.List>
            <Command.Item value="open" onSelect={() => openRecord(recordType, id)}>
              <IconExternalLink />
              {recordType === TOUR ? t('Open tour') : t('Open record')}
            </Command.Item>
            {recordType === TOUR && (
              <Command.Item value="builder" onSelect={() => openBuilder(id)}>
                <IconLayoutList />
                {t('Open tour builder')}
              </Command.Item>
            )}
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
  const { openRecord } = useRecordNavigation();

  return (
    <RecordTableInlineCell>
      <RecordTableInlineCell.Anchor title={children} onClick={() => openRecord(recordType, id)}>
        <span className="truncate">{children}</span>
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

const PictureHead = () => {
  const { t } = useTranslation('tms');

  return (
    <span className="flex h-full w-full items-center justify-center" title={t('Picture')}>
      <IconPhoto aria-label={t('Picture')} className="size-4 text-muted-foreground" />
    </span>
  );
};

const Thumb = ({ url, alt }: { url: string | null; alt: string }) => (
  <RecordTableInlineCell className="justify-center">
    {url ? (
      <img src={url} alt={alt} className="size-6 rounded object-cover" />
    ) : (
      <span className="flex size-6 items-center justify-center rounded bg-muted">
        <IconPhoto aria-hidden className="size-3.5 text-muted-foreground" />
      </span>
    )}
  </RecordTableInlineCell>
);

/** A row's picture, as core's product list shows it: a narrow column pinned before the name. */
export const pictureColumn = <T extends { id: string }>(
  url: (row: T) => string | null,
  alt: (row: T) => string,
): RecordTableColumnDef<T> => ({
  id: 'picture',
  size: 36,
  header: () => <PictureHead />,
  cell: ({ row }) => <Thumb url={url(row.original)} alt={alt(row.original)} />,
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
