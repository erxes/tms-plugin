import { readFile } from 'node:fs/promises';
import { expect, expectAccessible, test } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

const byName = (a = '', b = '') => a.localeCompare(b);

test('a member rooms a departure’s travellers by what they asked for and exports the list', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 4);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [
      { firstName: 'Сараа', roomType: 'single' },
      { firstName: 'Бат', roomType: 'twin' },
      { firstName: 'Дулмаа', roomType: 'twin' },
    ],
  });

  await tms.bookings.confirm({ id: booking.id });
  await page.goto(`/tms/departures/${departure.id}`);
  await openTab(page, 'Өрөө хуваарилалт');
  await expect(
    page.getByText('Шаардлагатай өрөө: Хоёр ортой 1 · Ганц 1 · хүсэлтээс тооцсон'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Үлдсэнийг өрөөнд хуваарилах' }).click();

  for (const name of ['Сараа', 'Бат', 'Дулмаа']) {
    await expect(page.getByRole('combobox', { name: `Өрөө · ${name}` })).not.toHaveText('Өрөөгүй');
  }

  await expectAccessible(page);

  // The single traveller sleeps alone, the two who asked for a twin share one.
  const { rooms, passengers } = await tms.rooming.get({ departureId: departure.id });
  const named = new Map(passengers.map(({ id, firstName }) => [id, firstName]));

  expect(
    rooms
      .map(({ roomType, occupantIds }) => ({
        roomType,
        names: occupantIds.map((id) => named.get(id) ?? id).toSorted(byName),
      }))
      .toSorted((a, b) => byName(a.roomType, b.roomType)),
  ).toEqual([
    { roomType: 'single', names: ['Сараа'] },
    { roomType: 'twin', names: ['Бат', 'Дулмаа'] },
  ]);

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV татах' }).click(),
  ]);

  const csv = await readFile(await file.path(), 'utf8');

  for (const name of ['Сараа', 'Бат', 'Дулмаа']) expect(csv).toContain(name);
  expect(errors).toEqual([]);
});
