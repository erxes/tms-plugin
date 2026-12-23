import { expect, expectAccessible, test, unique } from './fixtures.ts';
import type { coreClient } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

const KEY = 'e2eRoomNote';

/** Core's Data Extensions field on TMS bookings, made once and kept for later runs. */
const roomNoteField = async (api: ReturnType<typeof coreClient>) => {
  const recordType = 'tms.booking';
  const { data } = await api.dataFields.list({ recordType });

  return (
    data.find((field) => field.key === KEY) ??
    (await api.dataFields.create({
      recordType,
      key: KEY,
      label: 'Өрөөний тэмдэглэл',
      type: 'text',
    }))
  );
};

test('a member fills a Data Extensions field on a booking and TMS keeps it', async ({
  page,
  api,
  tms,
  errors,
}) => {
  await roomNoteField(api);

  const departure = await openDeparture(tms, 2);

  const booking = await tms.bookings.create({
    departureId: departure.id,
    passengers: [{ firstName: 'Сараа' }],
  });

  const note = `Цонхтой өрөө ${unique()}`;

  await page.goto(`/tms/bookings/${booking.id}`);
  await openTab(page, 'Талбарууд');
  await page.getByRole('textbox', { name: 'Өрөөний тэмдэглэл' }).fill(note);
  await page.getByRole('button', { name: 'Хадгалах' }).click();
  await expect(page.getByRole('region', { name: 'Мэдэгдлүүд' })).toContainText(
    'Өөрчлөлт хадгалагдлаа',
  );
  await expectAccessible(page);

  await expect
    .poll(async () => JSON.stringify(await tms.properties.get({ type: 'booking', id: booking.id })))
    .toContain(note);

  await page.reload();
  await openTab(page, 'Талбарууд');
  await expect(page.getByRole('textbox', { name: 'Өрөөний тэмдэглэл' })).toHaveValue(note);
  expect(errors).toEqual([]);
});
