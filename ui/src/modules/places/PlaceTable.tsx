import { IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import type { MenuItem } from '~/components/MoreMenu.tsx';
import { RecordRowMenu } from '~/components/RecordRowMenu.tsx';
import { RowMenu } from '~/components/RowMenu.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import type { Place, PlaceKind } from './kinds.ts';
import { PlaceThumb, usePlaces } from './PlacePicks.tsx';

interface Row {
  name: string;
  place?: Place;
}

const PlaceMenu = ({
  kind,
  row,
  onRemove,
}: {
  kind: PlaceKind;
  row: Row;
  onRemove: (name: string) => void;
}) => {
  const { t } = useTranslation('tms');

  const remove: MenuItem = {
    label: t('Remove'),
    icon: IconX,
    shown: true,
    run: () => onRemove(row.name),
    destructive: true,
  };

  return row.place ? (
    <RecordRowMenu recordType={kind.recordType} id={row.place.id} actions={[remove]} />
  ) : (
    <RowMenu items={[remove]} />
  );
};

const columnsOf = (kind: PlaceKind): Column<Row>[] => [
  {
    header: 'Name',
    cell: (row) => (
      <span className="flex items-center gap-2">
        {row.place ? (
          <PlaceThumb place={row.place} decorative />
        ) : (
          <span aria-hidden className="size-5 shrink-0 rounded-sm bg-muted" />
        )}
        {row.place ? (
          <RecordLink contentType={kind.recordType} contentId={row.place.id}>
            {row.name}
          </RecordLink>
        ) : (
          row.name
        )}
      </span>
    ),
  },
  { header: 'Tours', cell: (row) => row.place?.tours ?? '', align: 'end' },
];

/**
 * A tour's picks from a kind's library, as its add-ons are listed: each with its picture,
 * opening its record, and with `onRemove`, a menu item that takes it off.
 */
export const PlaceTable = ({
  kind,
  names,
  empty,
  onRemove,
}: {
  kind: PlaceKind;
  names: string[];
  empty: string;
  onRemove?: (name: string) => void;
}) => {
  const { named, pending } = usePlaces(kind);

  return (
    <DataList
      rows={names.map((name) => ({ name, place: named(name) }))}
      rowKey={(row) => row.name}
      renderMenu={
        onRemove ? (row) => <PlaceMenu kind={kind} row={row} onRemove={onRemove} /> : undefined
      }
      columns={columnsOf(kind)}
      pending={pending}
      empty={empty}
    />
  );
};
