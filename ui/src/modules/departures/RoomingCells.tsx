import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Input, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowMenu } from '~/components/RowMenu.tsx';
import { label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ROOM_TYPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';
import type { Room } from './roomingSheet.ts';

const useRoomingChange = () => useAfterChange([orpc.rooming.key()]);

/** A room's number or name, saved when the field loses focus. */
export const RoomLabel = ({ room, name }: { room: Room; name: string }) => {
  const { t } = useTranslation('tms');
  const update = useMutation(orpc.rooming.updateRoom.mutationOptions(useRoomingChange()));

  return (
    <Input
      className="h-7 w-28"
      aria-label={`${t('Room number')} · ${name}`}
      placeholder={name}
      defaultValue={room.label}
      disabled={update.isPending}
      onBlur={(event) => {
        const next = event.currentTarget.value.trim();

        if (next !== room.label) update.mutate({ id: room.id, label: next });
      }}
    />
  );
};

export const RoomTypePicker = ({ room, name }: { room: Room; name: string }) => {
  const { t } = useTranslation('tms');
  const update = useMutation(orpc.rooming.updateRoom.mutationOptions(useRoomingChange()));

  return (
    <Select
      value={room.roomType}
      disabled={update.isPending}
      onValueChange={(next) => {
        const roomType = ROOM_TYPES.find((option) => option === next);

        if (roomType) update.mutate({ id: room.id, roomType });
      }}
    >
      <Select.Trigger className="h-7 w-28" aria-label={`${t('Room type')} · ${name}`}>
        <Select.Value>{label(room.roomType)}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {ROOM_TYPES.map((option) => (
          <Select.Item key={option} value={option}>
            {label(option)}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

export const RoomMenu = ({ room }: { room: Room }) => {
  const { t } = useTranslation('tms');
  const remove = useMutation(orpc.rooming.removeRoom.mutationOptions(useRoomingChange()));

  return (
    <RowMenu
      items={[
        {
          label: t('Remove'),
          icon: IconTrash,
          shown: true,
          run: () => remove.mutate({ id: room.id }),
          destructive: true,
        },
      ]}
    />
  );
};

/** `none` takes the passenger out of their room: a select has no empty choice. */
const NO_ROOM = 'none';

/** Moves a passenger to another room of the list, or out of theirs. */
export const RoomPicker = ({
  passengerId,
  name,
  roomId,
  rooms,
}: {
  passengerId: string;
  name: string;
  roomId: string | null;
  rooms: { id: string; name: string }[];
}) => {
  const { t } = useTranslation('tms');
  const move = useMutation(orpc.rooming.move.mutationOptions(useRoomingChange()));
  const current = rooms.find((room) => room.id === roomId);

  return (
    <Select
      value={roomId ?? NO_ROOM}
      disabled={move.isPending}
      onValueChange={(next) =>
        move.mutate({ passengerId, roomId: !next || next === NO_ROOM ? null : next })
      }
    >
      <Select.Trigger className="h-7 w-36" aria-label={`${t('Room')} · ${name}`}>
        <Select.Value>{current?.name ?? t('No room')}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        <Select.Item value={NO_ROOM}>{t('No room')}</Select.Item>
        {rooms.map((room) => (
          <Select.Item key={room.id} value={room.id}>
            {room.name}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
