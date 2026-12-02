import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { type Client, clientAs, newOrg, openDeparture } from '#/test/helpers.ts';

type Preference = 'single' | 'twin' | 'double' | 'triple' | 'shared';

/** A confirmed booking of one passenger per entry, named and with the room each asks for. */
const book = async (client: Client, departureId: string, party: [string, Preference][]) => {
  const booking = await client.bookings.create({
    departureId,
    passengers: party.map(([firstName, roomType]) => ({ firstName, roomType })),
  });

  await client.bookings.confirm({ id: booking.id });

  const { passengers } = await client.bookings.get({ id: booking.id });

  return { booking, ids: passengers.map((passenger) => passenger.id) };
};

/** Each room as its type, whether it is an unplanned single, and who is in it by first name. */
const listOf = async (client: Client, departureId: string) => {
  const rooming = await client.rooming.get({ departureId });
  const names = new Map(rooming.passengers.map((person) => [person.id, person.firstName]));

  return rooming.rooms.map((room) => ({
    roomType: room.roomType,
    unplannedSingle: room.unplannedSingle,
    label: room.label,
    names: room.occupantIds.map((id) => names.get(id)),
  }));
};

const dayAfter = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const NO_ROOMS = { single: 0, twin: 0, double: 0, triple: 0, unplannedSingles: 0 };

describe('rooming', () => {
  it('rooms passengers by their preferences, sharers together and solos in pairs', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    await book(client, departure.id, [
      ['Anu', 'twin'],
      ['Bold', 'twin'],
    ]);
    await book(client, departure.id, [['Chimeg', 'single']]);
    await book(client, departure.id, [['Dulam', 'shared']]);
    await book(client, departure.id, [['Enkh', 'shared']]);
    await book(client, departure.id, [['Gerel', 'shared']]);

    const couple = await book(client, departure.id, [
      ['Khulan', 'double'],
      ['Mönkh', 'twin'],
    ]);

    const [khulan, monkh] = couple.ids;

    await client.passengers.update({ id: monkh ?? '', shareWithId: khulan ?? '' });

    await expect(client.rooming.counts({ departureId: departure.id })).resolves.toEqual({
      ...NO_ROOMS,
      single: 2,
      twin: 2,
      double: 1,
      unplannedSingles: 1,
      saved: false,
    });

    await expect(client.rooming.generate({ departureId: departure.id })).resolves.toEqual({
      added: 5,
    });
    expect(await listOf(client, departure.id)).toEqual([
      { roomType: 'twin', unplannedSingle: false, label: '', names: ['Anu', 'Bold'] },
      { roomType: 'single', unplannedSingle: false, label: '', names: ['Chimeg'] },
      { roomType: 'double', unplannedSingle: false, label: '', names: ['Khulan', 'Mönkh'] },
      { roomType: 'twin', unplannedSingle: false, label: '', names: ['Dulam', 'Enkh'] },
      { roomType: 'single', unplannedSingle: true, label: '', names: ['Gerel'] },
    ]);

    // A solo who books later shares the room the unplanned single had alone.
    await book(client, departure.id, [['Oyun', 'shared']]);
    await expect(client.rooming.generate({ departureId: departure.id })).resolves.toEqual({
      added: 0,
    });
    expect((await listOf(client, departure.id)).at(-1)).toEqual({
      roomType: 'twin',
      unplannedSingle: false,
      label: '',
      names: ['Gerel', 'Oyun'],
    });
    await expect(client.rooming.counts({ departureId: departure.id })).resolves.toEqual({
      ...NO_ROOMS,
      single: 1,
      twin: 3,
      double: 1,
      saved: true,
    });
  });

  it('keeps staff edits when it rooms newcomers and drops those who cancel', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    const pair = await book(client, departure.id, [
      ['Anu', 'twin'],
      ['Bold', 'twin'],
    ]);

    const solo = await book(client, departure.id, [['Chimeg', 'twin']]);

    await client.rooming.generate({ departureId: departure.id });

    const [twin, single] = (await client.rooming.get({ departureId: departure.id })).rooms;
    const triple = await client.rooming.addRoom({ departureId: departure.id, roomType: 'triple' });

    await client.rooming.updateRoom({ id: twin?.id ?? '', label: '101' });
    await expect(
      client.rooming.move({ passengerId: solo.ids[0] ?? '', roomId: twin?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: 'A twin room sleeps 2' });
    await client.rooming.move({ passengerId: solo.ids[0] ?? '', roomId: triple.id });
    await client.rooming.removeRoom({ id: single?.id ?? '' });
    await expect(
      client.rooming.updateRoom({ id: twin?.id ?? '', roomType: 'single' }),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: 'A single room sleeps 1' });

    await book(client, departure.id, [['Dorj', 'single']]);
    await client.rooming.generate({ departureId: departure.id });

    expect(await listOf(client, departure.id)).toEqual([
      { roomType: 'twin', unplannedSingle: false, label: '101', names: ['Anu', 'Bold'] },
      { roomType: 'triple', unplannedSingle: false, label: '', names: ['Chimeg'] },
      { roomType: 'single', unplannedSingle: false, label: '', names: ['Dorj'] },
    ]);

    await client.bookings.cancel({ id: pair.booking.id, reason: 'Changed plans' });
    await client.rooming.generate({ departureId: departure.id });

    expect((await listOf(client, departure.id)).map((room) => room.names)).toEqual([
      ['Chimeg'],
      ['Dorj'],
    ]);
  });

  it('lists the stays and hides passport numbers without the personal-data permission', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { tour, departure } = await openDeparture(client, 10);
    const draft = await client.itineraries.createDraft({ tourId: tour.id });

    await client.itineraries.saveDays({
      id: draft.id,
      days: [
        { dayNumber: 1, title: 'Dunes', accommodation: 'Gobi ger camp' },
        { dayNumber: 2, title: 'Canyon', accommodation: 'Gobi ger camp' },
        { dayNumber: 3, title: 'Home' },
      ],
    });
    await client.itineraries.publish({ id: draft.id });
    await client.departures.update({ id: departure.id, itineraryId: draft.id });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', documentNumber: 'E1234567', nationality: 'MN' }],
    });

    await client.bookings.confirm({ id: booking.id });

    const rooming = await client.rooming.get({ departureId: departure.id });

    expect(rooming.stays).toEqual([
      {
        name: 'Gobi ger camp',
        supplierName: null,
        nights: [
          { dayNumber: 1, date: departure.startDate },
          { dayNumber: 2, date: dayAfter(departure.startDate) },
        ],
      },
    ]);
    expect(rooming.passengers).toMatchObject([
      { documentNumber: 'E1234567', nationality: 'MN', personalHidden: false },
    ]);

    const guide = clientAs(org, [PERMISSIONS.view, PERMISSIONS.bookingView], 'guide');

    await expect(guide.rooming.get({ departureId: departure.id })).resolves.toMatchObject({
      passengers: [{ documentNumber: '', nationality: 'MN', personalHidden: true }],
    });
    await expect(guide.rooming.generate({ departureId: departure.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs(newOrg()).rooming.get({ departureId: departure.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('charges the single supplement only for a single room and keeps roommates in one booking', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client, 10);

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Bat', roomType: 'shared' }],
    });

    expect(booking.totalAmount).toBe(1_000_000);

    const other = await book(client, departure.id, [['Od', 'twin']]);
    const [bat] = (await client.bookings.get({ id: booking.id })).passengers;

    await expect(
      client.passengers.update({ id: bat?.id ?? '', shareWithId: other.ids[0] ?? '' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A passenger shares a room with another passenger of the same booking',
    });

    await client.passengers.update({ id: bat?.id ?? '', roomType: 'single' });

    await expect(client.bookings.get({ id: booking.id })).resolves.toMatchObject({
      totalAmount: 1_150_000,
      passengers: [{ roomType: 'single', shareWithId: null }],
    });
  });
});
