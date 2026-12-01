import { getI18n } from 'react-i18next';
import type { Cell } from '~/lib/csv.ts';
import type { Outputs } from '~/lib/api.ts';
import { day, label } from '~/lib/format.ts';

export type RoomingList = Outputs['rooming']['get'];

export type Room = RoomingList['rooms'][number];

export type Traveller = RoomingList['passengers'][number];

type Stay = RoomingList['stays'][number];

const t = (key: string, values: Record<string, unknown> = {}) =>
  getI18n().t(key, { ns: 'tms', ...values });

/** The room's number or name, else its place on the list. */
export const roomName = (room: Room, index: number) =>
  room.label || t('Room {{number}}', { number: index + 1 });

export const documentOf = (person: Traveller) =>
  person.personalHidden
    ? ''
    : [person.documentType, person.documentNumber].filter(Boolean).join(' ');

export const needsOf = (person: Traveller) =>
  [person.dietaryRequirements, person.specialRequirements].filter(Boolean).join(' · ');

/** `Gobi ger camp · Nomad Tours: 1 Jul, 2 Jul`. */
export const stayTitle = (stay: Stay) =>
  `${[stay.name, stay.supplierName].filter(Boolean).join(' · ')}: ${stay.nights
    .map((night) => day(night.date))
    .join(', ')}`;

const HEADER = [
  'Room',
  'Room type',
  'Last name',
  'First name',
  'Nationality',
  'Document',
  'Asked for',
  'Booking',
  'Dietary needs',
  'Special needs',
];

const line = (person: Traveller, room: string, roomType: string): Cell[] => [
  room,
  roomType,
  person.lastName,
  person.firstName,
  person.nationality,
  documentOf(person),
  label(person.roomType),
  person.bookingNumber,
  person.dietaryRequirements,
  person.specialRequirements,
];

/** One line per passenger, room by room, then those without a room. */
const sheetRows = (list: RoomingList): Cell[][] => {
  const byId = new Map(list.passengers.map((person) => [person.id, person]));
  const roomed = new Set(list.rooms.flatMap((room) => room.occupantIds));

  return [
    ...list.rooms.flatMap((room, index) =>
      room.occupantIds.flatMap((id) => {
        const person = byId.get(id);

        return person ? [line(person, roomName(room, index), label(room.roomType))] : [];
      }),
    ),
    ...list.passengers
      .filter((person) => !roomed.has(person.id))
      .map((person) => line(person, t('No room'), '')),
  ];
};

/** The sheet once, or once per stay with the stay in front: a list for each hotel. */
export const exportRows = (list: RoomingList): Cell[][] => {
  const rows = sheetRows(list);

  if (!list.stays.length) return rows;

  return list.stays.flatMap((stay) => rows.map((row) => [stayTitle(stay), ...row]));
};

export const exportHeader = (list: RoomingList) =>
  list.stays.length ? ['Stay', ...HEADER] : HEADER;

const cellOf = (page: Document, tag: 'td' | 'th', value: Cell) => {
  const cell = page.createElement(tag);

  cell.textContent = value === null ? '' : String(value);

  return cell;
};

const tableOf = (page: Document, header: string[], rows: Cell[][]) => {
  const table = page.createElement('table');
  const head = table.createTHead().insertRow();

  for (const title of header) head.append(cellOf(page, 'th', t(title)));

  const body = table.createTBody();

  for (const row of rows) body.insertRow().append(...row.map((value) => cellOf(page, 'td', value)));

  return table;
};

const STYLE =
  'body{font:12px sans-serif;margin:16px}h1{font-size:16px}h2{font-size:14px;margin-top:20px}' +
  'table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px;text-align:left}' +
  'h2{break-before:page}h2:first-of-type{break-before:auto}';

/** Opens the list in a new window as a page per stay and asks the browser to print it. */
export const printRooming = (title: string, list: RoomingList) => {
  const opened = window.open('', '_blank');

  if (!opened) return;

  const page = opened.document;
  const style = page.createElement('style');
  const heading = page.createElement('h1');

  page.title = title;
  style.textContent = STYLE;
  heading.textContent = title;
  page.head.append(style);
  page.body.append(heading);

  const rows = sheetRows(list);
  const stays = list.stays.length ? list.stays.map(stayTitle) : [''];

  for (const stay of stays) {
    if (stay) {
      const subtitle = page.createElement('h2');

      subtitle.textContent = stay;
      page.body.append(subtitle);
    }

    page.body.append(tableOf(page, HEADER, rows));
  }

  opened.print();
};
