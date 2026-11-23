import { expect, expectAccessible, test } from './fixtures.ts';

test.describe.configure({ mode: 'serial' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a member changes the booking prefix and the deposit, and a wrong value is marked in Mongolian [${colorScheme}]`, async ({
    page,
    tms,
  }) => {
    const before = await tms.settings.get();

    await page.emulateMedia({ colorScheme });
    await page.goto('/tms/settings');

    const deposit = page.getByRole('textbox', { name: 'Урьдчилгаа' });
    const save = page.getByRole('button', { name: 'Тохиргоо хадгалах' });

    // A deposit over 100% is marked, the field takes the focus, and nothing is saved.
    await deposit.fill('150');
    await save.click();
    await expect(page.getByText('0-ээс 100 хүртэлх бүхэл хувь оруулна уу')).toBeVisible();
    await expect(deposit).toBeFocused();
    expect((await tms.settings.get()).depositPercent).toBe(before.depositPercent);

    // The prefix is typed in capitals whatever the member types.
    await page.getByRole('textbox', { name: 'Угтвар' }).fill('tour');
    await expect(page.getByRole('textbox', { name: 'Угтвар' })).toHaveValue('TOUR');
    await deposit.fill('30');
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

test('the Receipts section has how receipts print, with the way to eBarimt’s setup', async ({
  page,
}) => {
  await page.goto('/tms/settings');
  await page
    .getByRole('navigation', { name: 'Тохиргооны хэсгүүд' })
    .getByRole('button', { name: 'Баримт', exact: true })
    .click();

  const receipts = page.locator('#receipts');

  await expect(receipts).toBeInViewport();
  await expect(receipts.getByText('Баримт', { exact: true }).first()).toBeVisible();
  await expect(receipts.getByRole('link', { name: 'И-баримт тохируулах' }).first()).toHaveAttribute(
    'href',
    '/settings/integrations/ebarimt',
  );
  await expectAccessible(page);
});
