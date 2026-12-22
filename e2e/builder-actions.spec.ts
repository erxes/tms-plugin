import { expect, test, unique } from './fixtures.ts';

test('the step controls stay together, validate, discard and save the current form', async ({
  page,
  tms,
}) => {
  const tour = await tms.tours.create({
    name: `Говь ${unique()}`,
    currency: 'MNT',
    durationDays: 1,
    market: 'domestic',
  });

  await page.goto(`/tms/tours/${tour.id}/builder`);
  const steps = page.getByRole('navigation', { name: 'Аялал бүтээх алхмууд' });
  const sidebar = page.getByRole('complementary').filter({ has: steps });
  const save = sidebar.getByRole('button', { name: 'Үндсэн мэдээлэл хадгалах' });
  const cancel = sidebar.getByRole('button', { name: 'Цуцлах', exact: true });
  const next = sidebar.getByRole('button', { name: /^Дараах:/ });
  const back = sidebar.getByRole('button', { name: /^Буцах:/ });
  const name = page.getByRole('textbox', { name: 'Нэр', exact: true });
  const market = page.getByRole('combobox', { name: 'Жуулчны урсгал' });

  await expect(name).toHaveValue(tour.name);
  await expect(page.getByRole('button', { name: 'Үндсэн мэдээлэл хадгалах' })).toHaveCount(1);
  await expect(back).toHaveCount(0);

  for (const size of [
    { width: 1200, height: 640 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(next).toBeInViewport({ ratio: 1 });
    const list = await steps.boundingBox();
    const button = await save.boundingBox();

    if (!list || !button) throw new Error('Missing steps or save button');
    expect(button.y).toBeGreaterThanOrEqual(list.y + list.height);
  }

  await name.clear();
  await market.click();
  await page.getByRole('option', { name: 'Гадагшаа' }).click();
  await save.click();
  await expect(name).toBeFocused();
  await expect(page.getByText('Энэ талбарыг бөглөнө үү')).toBeVisible();
  await cancel.click();
  await expect(name).toHaveValue(tour.name);
  await expect(market).toContainText('Дотоодын');
  await expect(page.getByText('Энэ талбарыг бөглөнө үү')).toHaveCount(0);

  await name.fill('Өөрчлөлт');
  await name.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Үлдэх' }).click();
  await expect(name).toHaveValue('Өөрчлөлт');
  await name.fill(tour.name + ' 2');
  await name.press('Enter');
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).name).toBe(tour.name + ' 2');
  await next.click();
  await expect(page.getByRole('heading', { name: 'Очих газар ба ангилал' })).toBeVisible();
  await expect(save).toHaveCount(0);
  await expect(cancel).toHaveCount(0);
  await back.click();
  await expect(name).toHaveValue(tour.name + ' 2');
  await page.reload();
  await expect(name).toHaveValue(tour.name + ' 2');
});
