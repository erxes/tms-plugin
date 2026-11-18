import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { openTab } from './records.ts';
import { openDeparture } from './tours.ts';

test('a member finds a guide by name in the picker and puts them on a departure', async ({
  page,
  tms,
  errors,
}) => {
  const departure = await openDeparture(tms, 4);
  const name = `Сараа ${unique()}`;

  await tms.resources.create({ type: 'guide', name });
  await page.goto(`/tms/departures/${departure.id}`);
  await openTab(page, 'Баг');
  await page.getByRole('button', { name: 'Томилох' }).first().click();

  // The picker asks the server for what was typed, so any guide can be found.
  await page.getByRole('button', { name: /^Нөөц/ }).click();
  await page.getByPlaceholder('Хайх').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).click();
  await page.getByRole('button', { name: 'Томилох' }).last().click();

  await expect(page.getByRole('cell', { name })).toBeVisible();
  // Checked once the form closes: erxes-ui's picker trigger in a required form row carries
  // aria-required on a button, which axe refuses (a core gap).
  await expectAccessible(page);
  expect(await tms.assignments.list({ departureId: departure.id })).toMatchObject([
    { resourceName: name },
  ]);
  expect(errors).toEqual([]);
});
