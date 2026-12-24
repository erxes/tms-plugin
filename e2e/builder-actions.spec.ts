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
  await expect(page.getByText('Тэмдэглэсэн талбаруудыг шалгана уу', { exact: true })).toBeVisible();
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
  await expect(page.getByText('Өөрчлөлт хадгалагдлаа', { exact: true })).toBeVisible();
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).name).toBe(tour.name + ' 2');
  await next.click();
  await expect(page.getByRole('heading', { name: 'Очих газар ба ангилал' })).toBeVisible();
  await expect(save).toHaveCount(0);
  await expect(cancel).toHaveCount(0);
  await back.click();
  await expect(name).toHaveValue(tour.name + ' 2');
  await expect(page).toHaveURL(/step=basics/);
  await page.reload();
  await expect(name).toHaveValue(tour.name + ' 2');
});

test('step progress updates on save and all nine steps fit on a phone', async ({ page, tms }) => {
  const tour = await tms.tours.create({
    name: `Говь ${unique()}`,
    currency: 'MNT',
    durationDays: 2,
  });

  await page.goto(`/tms/tours/${tour.id}/builder`);

  const nav = page.getByRole('navigation', { name: 'Аялал бүтээх алхмууд' });
  const steps = nav.getByRole('button');
  const basics = nav.getByRole('button', { name: /Үндсэн мэдээлэл/ });
  const progress = nav.getByRole('progressbar');
  await expect(steps).toHaveCount(9);
  await expect(basics).toHaveAttribute('aria-current', 'step');
  await expect(basics).toHaveAccessibleName(/Нийтлэхэд шаардлагатай/);
  await expect(progress).toHaveJSProperty('value', 1);
  await expect(nav.getByText('9 алхмаас 1 нь дууссан')).toBeVisible();

  await basics.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('Жуулчны урсгал');
  await page.mouse.move(0, 0);
  await basics.focus();
  await page.keyboard.press('Tab');
  await expect(steps.nth(1)).toBeFocused();
  await expect(page.getByRole('tooltip', { name: /Нэмбэл сайн/ })).toContainText(
    'Дор хаяж нэг очих газар',
  );
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Жуулчны урсгал' }).click();
  await page.getByRole('option', { name: 'Дотоодын' }).click();
  await expect(progress).toHaveJSProperty('value', 1);
  await page.getByRole('button', { name: 'Үндсэн мэдээлэл хадгалах' }).click();
  await expect(basics).toHaveAccessibleName(/Дууссан/);
  await expect(progress).toHaveJSProperty('value', 2);
  await expect(nav.getByText('9 алхмаас 2 нь дууссан')).toBeVisible();

  await page.setViewportSize({ width: 360, height: 800 });
  await expect(steps.first()).toBeInViewport({ ratio: 1 });
  await expect(steps.last()).toBeInViewport({ ratio: 1 });
  await steps.last().click();
  await expect(page.getByRole('heading', { name: 'Урьдчилан харах ба нийтлэх' })).toBeVisible();
  await page.reload();
  await expect(steps.last()).toHaveAttribute('aria-current', 'step');
  await expect(progress).toHaveJSProperty('value', 2);
});

test('going on with unsaved changes saves them first', async ({ page, tms }) => {
  const tour = await tms.tours.create({
    name: `Говь ${unique()}`,
    currency: 'MNT',
    durationDays: 1,
    market: 'domestic',
  });

  await page.goto(`/tms/tours/${tour.id}/builder`);

  const name = page.getByRole('textbox', { name: 'Нэр', exact: true });
  const next = page.getByRole('button', { name: /^Хадгалаад дараах/ });

  // A field that is wrong keeps the member on the step, with the field to correct.
  await name.fill('');
  await next.click();
  await expect(page.getByText('Энэ талбарыг бөглөнө үү')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Үндсэн мэдээлэл' })).toBeVisible();

  await name.fill(`${tour.name} 2`);
  await next.click();
  await expect(page.getByRole('heading', { name: 'Очих газар ба ангилал' })).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect.poll(async () => (await tms.tours.get({ id: tour.id })).name).toBe(`${tour.name} 2`);
});
