import type { RoomPreference, RoomType } from '#/db/schema/bookings.ts';

/** How many sleep in each room type. */
export const ROOM_CAPACITY: Record<RoomType, number> = { single: 1, twin: 2, double: 2, triple: 3 };

export interface Traveller {
  id: string;
  bookingId: string;
  roomType: RoomPreference;
  shareWithId: string | null;
}

interface PlannedRoom {
  roomType: RoomType;
  unplannedSingle: boolean;
  occupants: string[];
}

/** A solo traveller moved into a room an unplanned single had alone. */
interface Join {
  roomId: string;
  passengerId: string;
}

const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, index * size + size),
  );

/** The booking's passengers linked by "share with", each group in booking order. */
const linkedGroups = (party: Traveller[]) => {
  const root = new Map(party.map((traveller) => [traveller.id, traveller.id]));

  const find = (id: string): string => {
    const parent = root.get(id) ?? id;

    return parent === id ? id : find(parent);
  };

  for (const traveller of party) {
    if (traveller.shareWithId && root.has(traveller.shareWithId)) {
      root.set(find(traveller.id), find(traveller.shareWithId));
    }
  }

  return Map.groupBy(party, (traveller) => find(traveller.id));
};

/** Two who share pick a double when either asked for one; three take a triple. */
const typeFor = (group: Traveller[]): RoomType => {
  if (group.length >= 3) return 'triple';

  return group.some((traveller) => traveller.roomType === 'double') ? 'double' : 'twin';
};

/**
 * Rooms for one booking's passengers; whoever is left without a roommate goes back as a solo.
 * Linked passengers room together, then each asked-for type fills its rooms in booking order.
 */
const roomsOfParty = (party: Traveller[]) => {
  const rooms: PlannedRoom[] = [];
  const solos: Traveller[] = [];
  const unlinked: Traveller[] = [];

  const room = (roomType: RoomType, group: Traveller[]) =>
    rooms.push({ roomType, unplannedSingle: false, occupants: group.map(({ id }) => id) });

  for (const group of linkedGroups(party).values()) {
    if (group.length === 1) {
      unlinked.push(...group);
      continue;
    }

    for (const part of chunks(group, 3)) {
      if (part.length === 1) solos.push(...part);
      else room(typeFor(part), part);
    }
  }

  const wanting = Map.groupBy(unlinked, (traveller) => traveller.roomType);

  for (const traveller of wanting.get('single') ?? []) room('single', [traveller]);

  solos.push(...(wanting.get('shared') ?? []));

  for (const roomType of ['twin', 'double', 'triple'] as const) {
    for (const part of chunks(wanting.get(roomType) ?? [], ROOM_CAPACITY[roomType])) {
      if (part.length === 1) solos.push(...part);
      else room(part.length === ROOM_CAPACITY[roomType] ? roomType : 'twin', part);
    }
  }

  return { rooms, solos };
};

/**
 * The rooms for travellers not yet in one. Passengers of a booking room together as they asked;
 * solos left over share a twin with another solo, first filling `alone` (rooms an unplanned
 * single has to themself), and an odd one out is an unplanned single. Passenger data has no
 * gender, so solos pair in the order they booked; staff move them where that won't do.
 */
export const planRooms = (travellers: Traveller[], alone: string[] = []) => {
  const rooms: PlannedRoom[] = [];
  const solos: Traveller[] = [];

  for (const party of Map.groupBy(travellers, (traveller) => traveller.bookingId).values()) {
    const planned = roomsOfParty(party);

    rooms.push(...planned.rooms);
    solos.push(...planned.solos);
  }

  const joins: Join[] = alone.flatMap((roomId, index) => {
    const solo = solos[index];

    return solo ? [{ roomId, passengerId: solo.id }] : [];
  });

  for (const pair of chunks(solos.slice(joins.length), 2)) {
    rooms.push({
      roomType: pair.length === 2 ? 'twin' : 'single',
      unplannedSingle: pair.length === 1,
      occupants: pair.map(({ id }) => id),
    });
  }

  return { rooms, joins };
};
