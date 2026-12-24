import { IconPlus, IconPrinter, IconWand } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { ExportCsv } from '~/components/ExportCsv.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Departure } from '~/lib/api.ts';
import { fullName, label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RoomMenu, RoomLabel, RoomPicker, RoomTypePicker } from './RoomingCells.tsx';
import { RoomsNeededText } from './RoomsNeeded.tsx';
import {
  documentOf,
  exportHeader,
  exportRows,
  needsOf,
  printRooming,
  type Room,
  roomName,
  type RoomingList,
  stayTitle,
  type Traveller,
} from './roomingSheet.ts';

interface RoomRow extends Room {
  name: string;
  occupants: string;
  editing: boolean;
}

interface PersonRow extends Traveller {
  name: string;
  roomId: string | null;
  sharesWith: string;
  rooms: { id: string; name: string }[];
  editing: boolean;
}

const ROOM_COLUMNS: Column<RoomRow>[] = [
  {
    header: 'Room',
    cell: (row) => (row.editing ? <RoomLabel room={row} name={row.name} /> : row.name),
  },
  {
    header: 'Room type',
    cell: (row) =>
      row.editing ? <RoomTypePicker room={row} name={row.name} /> : label(row.roomType),
  },
  { header: 'Occupants', cell: (row) => row.occupants },
  {
    header: 'Unplanned single',
    cell: (row) => (row.unplannedSingle ? label('yes') : ''),
  },
];

const menuOf = (room: RoomRow) => <RoomMenu room={room} />;

const PERSON_COLUMNS: Column<PersonRow>[] = [
  { header: 'Passenger', cell: (row) => row.name },
  { header: 'Booking', cell: (row) => row.bookingNumber },
  { header: 'Asked for', cell: (row) => label(row.roomType) },
  { header: 'Share with', cell: (row) => row.sharesWith },
  { header: 'Document', cell: (row) => (row.personalHidden ? '•••' : documentOf(row)) },
  { header: 'Needs', cell: needsOf },
  {
    header: 'Room',
    cell: (row) =>
      row.editing ? (
        <RoomPicker passengerId={row.id} name={row.name} roomId={row.roomId} rooms={row.rooms} />
      ) : (
        (row.rooms.find((room) => room.id === row.roomId)?.name ?? '')
      ),
  },
];

const rowsOf = (list: RoomingList, editing: boolean) => {
  const names = new Map(list.passengers.map((person) => [person.id, fullName(person)]));
  const rooms = list.rooms.map((room, index) => ({ id: room.id, name: roomName(room, index) }));
  const roomOf = new Map(list.rooms.flatMap((room) => room.occupantIds.map((id) => [id, room.id])));

  return {
    rooms: list.rooms.map((room, index) => ({
      ...room,
      name: roomName(room, index),
      occupants: room.occupantIds.map((id) => names.get(id) ?? '').join(', '),
      editing,
    })),
    people: list.passengers.map((person) => ({
      ...person,
      name: names.get(person.id) ?? '',
      roomId: roomOf.get(person.id) ?? null,
      sharesWith: person.shareWithId ? (names.get(person.shareWithId) ?? '') : '',
      rooms,
      editing,
    })),
  };
};

/** Rooms the travellers not yet in one from their preferences, or adds an empty twin. */
const RoomingActions = ({ departureId }: { departureId: string }) => {
  const { t } = useTranslation('tms');
  const done = useAfterChange([orpc.rooming.key()]);
  const generate = useMutation(orpc.rooming.generate.mutationOptions(done));
  const add = useMutation(orpc.rooming.addRoom.mutationOptions(done));

  return (
    <>
      <Button
        size="sm"
        disabled={generate.isPending}
        title={t('Rooms those without a room; the rooms on the list stay as they are')}
        onClick={() => generate.mutate({ departureId })}
      >
        <IconWand />
        {t('Room the rest')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={add.isPending}
        onClick={() => add.mutate({ departureId, roomType: 'twin' })}
      >
        <IconPlus />
        {t('Add room')}
      </Button>
    </>
  );
};

/** Who sleeps where on the departure, one list for every hotel the itinerary names. */
export const Rooming = ({ departure }: { departure: Departure }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const query = useQuery(orpc.rooming.get.queryOptions({ input: { departureId: departure.id } }));
  const editing = !readOnly && can('tms.operation.manage');
  const list = query.data;
  const rows = list ? rowsOf(list, editing) : { rooms: [], people: [] };
  const title = `${t('Rooming list')} · ${departure.code}`;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        {t('Rooms needed')}: <RoomsNeededText departureId={departure.id} />
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {editing && <RoomingActions departureId={departure.id} />}
        {list && (
          <>
            <ExportCsv
              name={`rooming-${departure.code}`}
              header={exportHeader(list)}
              rows={exportRows(list)}
            />
            <Button size="sm" variant="outline" onClick={() => printRooming(title, list)}>
              <IconPrinter />
              {t('Print')}
            </Button>
          </>
        )}
      </div>
      {list?.stays.map((stay) => (
        <p key={stay.name} className="text-xs text-muted-foreground">
          {stayTitle(stay)}
        </p>
      ))}
      <DataList
        rows={rows.rooms}
        renderMenu={editing ? menuOf : undefined}
        error={query.error}
        pending={query.isPending}
        rowKey={(row) => row.id}
        columns={ROOM_COLUMNS}
        empty={t('No rooms yet')}
      />
      <DataList
        rows={rows.people}
        pending={query.isPending}
        rowKey={(row) => row.id}
        columns={PERSON_COLUMNS}
        empty={t('No passengers yet')}
      />
    </div>
  );
};
