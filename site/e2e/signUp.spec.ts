import { expect, test } from '@playwright/test';
import { newAddress, signUp } from './accounts.ts';
import { seeded } from './helpers.ts';
import { visitor } from './steps.ts';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

test('a wrong code keeps the step and the name; the right one then signs up', async ({ page }) => {
  const { gobi } = seeded();

  await signUp(page, gobi, {
    address: newAddress('h'),
    firstName: 'Khulan',
    beforeCode: async (code) => {
      await page.getByLabel('Code').fill(code === '000000' ? '111111' : '000000');
      await page.getByRole('button', { name: 'Create my account' }).click();
      await expect(page.getByText(/That code isn’t right/)).toBeVisible();
      await expect(page.getByLabel('Code')).toBeVisible();
    },
  });
  await expect(page.getByRole('banner').getByRole('link', { name: 'Khulan' })).toBeVisible();
});
