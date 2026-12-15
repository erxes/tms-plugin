import { IconX } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import type { Place, PlaceKind } from './kinds.ts';
import { PlaceThumb, usePlaces } from './PlacePicks.tsx';

interface Row {
  name: string;
  place?: Place;
}

const RemoveButton = ({ name, onRemove }: { name: string; onRemove: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={t('Remove {{name}}', { name })}
      onClick={onRemove}
    >
      <IconX />
    </Button>
  );
};

const columnsOf = (kind: PlaceKind, onRemove?: (name: string) => void): Column<Row>[] => [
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
  ...(onRemove
    ? [
        {
          header: '',
          cell: (row: Row) => <RemoveButton name={row.name} onRemove={() => onRemove(row.name)} />,
        },
      ]
    : []),
];

/**
 * A tour's picks from a kind's library, as its add-ons are listed: each with its picture,
 * opening its record, and with `onRemove`, a button that takes it off.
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
      columns={columnsOf(kind, onRemove)}
      pending={pending}
      empty={empty}
    />
  );
};
