import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, clientAs, newOrg, openDeparture, people } from '#/test/helpers.ts';

describe('operations settings', () => {
  it('confirms a booking only once every passenger has the details Settings ask for', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);

    await client.settings.update({ confirmNeedsDetails: ['nationality', 'contact'] });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    await expect(client.bookings.confirm({ id: booking.id })).rejects.toThrow(
      'Traveller 1 (nationality, email or phone)',
    );

    const { passengers } = await client.bookings.get({ id: booking.id });

    await client.passengers.update({ id: passengers[0]?.id ?? '', nationality: 'MN' });

    await expect(client.bookings.confirm({ id: booking.id })).rejects.toThrow(
      'Traveller 1 (email or phone)',
    );

    const complete = await client.bookings.create({
      departureId: departure.id,
      passengers: [{ firstName: 'Saraa', nationality: 'MN', phone: '+976 9911 2233' }],
    });

    await expect(client.bookings.confirm({ id: complete.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });

  it('names personal details only to members who may see them', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { departure } = await openDeparture(client);

    await client.settings.update({ confirmNeedsDetails: ['nationality', 'birthDate'] });

    const booking = await client.bookings.create({
      departureId: departure.id,
      passengers: people(1),
    });

    const office = clientAs(
      org,
      ALL.filter((permission) => permission !== PERMISSIONS.passengerPersonal),
    );

    await expect(office.bookings.confirm({ id: booking.id })).rejects.toThrow(
      'Traveller 1 (nationality, personal details)',
    );
    await expect(client.bookings.confirm({ id: booking.id })).rejects.toThrow(
      'Traveller 1 (nationality, birth date)',
    );
  });

  it('starts a new organisation with its checklist and cancel reasons in Mongolian', async () => {
    await expect(clientAs(newOrg()).settings.get()).resolves.toMatchObject({
      readinessChecklist: [
        'Хөтөч томилох',
        'Тээврийн хэрэгсэл, жолооч томилох',
        'Нийлүүлэгчийн үйлчилгээг баталгаажуулах',
        'Аялагчдын эцсийн жагсаалтыг шалгах',
        'Хөтөчид зааварчилгаа өгөх',
      ],
      bookingCancelReasons: [
        'Аялагч төлөвлөгөөгөө өөрчилсөн',
        'Өвчтэй болсон',
        'Виз олгоогүй',
        'Андуурч захиалсан',
      ],
      departureCancelReasons: [
        'Аялагч хүрэлцээгүй',
        'Цаг агаар',
        'Хөтөч эсвэл тээврийн хэрэгсэл боломжгүй',
        'Зам эсвэл байгалийн цогцолбор хаалттай',
      ],
    });
  });

  it('puts the checklist from Settings on a departure', async () => {
    const client = clientAs(newOrg());
    const { departure } = await openDeparture(client);

    await client.settings.update({ readinessChecklist: ['Book park permits', 'Brief the guide'] });

    const tasks = await client.tasks.addChecklist({ departureId: departure.id });

    expect(tasks.map((task) => task.title).toSorted()).toEqual([
      'Book park permits',
      'Brief the guide',
    ]);
    expect(tasks.every((task) => task.required)).toBe(true);
  });

  it('keeps each cancel reason once', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.settings.update({ bookingCancelReasons: ['Illness', 'illness'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    await expect(
      client.settings.update({ bookingCancelReasons: ['Illness', 'Weather'] }),
    ).resolves.toMatchObject({ bookingCancelReasons: ['Illness', 'Weather'] });
  });
});
