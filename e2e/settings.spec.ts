import { expect, expectAccessible, test } from './fixtures.ts';

test.describe.configure({ mode: 'serial' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a member changes the booking prefix and the deposit, and a wrong value is marked in Mongolian [${colorScheme}]`, async ({
    page,
    tms,
  }) => {
    const before = await tms.settings.get();

    await page.emulateMedia({ colorScheme });
    await page.goto('/tms/settings/sales');

    const deposit = page.getByRole('textbox', { name: 'Урьдчилгаа' });
    const save = page.getByRole('button', { name: 'Тохиргоо хадгалах' });

    // A deposit over 100% is marked, the field takes the focus, and nothing is saved.
    await deposit.fill('150');
    await save.click();
    await expect(page.getByText('0-ээс 100 хүртэлх бүхэл хувь оруулна уу')).toBeVisible();
    await expect(deposit).toBeFocused();
    expect((await tms.settings.get()).depositPercent).toBe(before.depositPercent);
    await deposit.fill('30');

    // Another page of the same form keeps the deposit while the member types the prefix there.
    await page.getByRole('link', { name: 'Захиалгын дугаар' }).first().click();
    await expect(page).toHaveURL('/tms/settings/bookings');

    const prefix = page.getByRole('textbox', { name: 'Угтвар' });

    // The prefix is typed in capitals whatever the member types.
    await prefix.fill('tour');
    await expect(prefix).toHaveValue('TOUR');
    await expectAccessible(page);
    await save.click();

    await expect(page.getByText('Тохиргоо хадгалагдлаа')).toBeVisible();
    expect(await tms.settings.get()).toMatchObject({ bookingPrefix: 'TOUR', depositPercent: 30 });

    // Put back what the other specs book with.
    await tms.settings.update({
      bookingPrefix: before.bookingPrefix,
      depositPercent: before.depositPercent,
    });
  });
}

test('settings have the sidebar to themselves: their groups, a summary of each page and the way back', async ({
  page,
}) => {
  await page.goto('/tms/settings');

  const back = page.getByRole('link', { name: 'Аялал руу буцах' });

  await expect(back).toBeVisible();

  for (const group of ['Ерөнхий', 'Захиалга', 'Мөнгө', 'Үйл ажиллагаа', 'Хандалт ба холболт']) {
    await expect(page.getByRole('region', { name: group, exact: true })).toBeVisible();
  }

  // Each page says what it is set to; Website API is last, under access and connections.
  await expect(page.getByText(/^Дараагийн захиалга /)).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Хандалт ба холболт' }).getByRole('link').last(),
  ).toHaveAttribute('href', '/tms/settings/website');
  await expectAccessible(page);

  await back.click();
  await expect(page).toHaveURL('/tms/overview');
});

test('the Receipts page has how receipts print, with the way to eBarimt’s setup', async ({
  page,
}) => {
  await page.goto('/tms/settings/receipts');

  await expect(page.getByText('Баримт', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'И-баримт тохируулах' }).first()).toHaveAttribute(
    'href',
    '/settings/integrations/ebarimt',
  );
  // It saves on its own: no Save bar while nothing else changed.
  await expect(page.getByRole('button', { name: 'Тохиргоо хадгалах' })).toHaveCount(0);
  await expectAccessible(page);
});
