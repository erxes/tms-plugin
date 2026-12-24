import type { Page } from '@playwright/test';
import { coreClient, expect, test, unique } from './fixtures.ts';
import { pickLanguage } from './records.ts';

const checkDetail = async (page: Page, tourId: string) => {
  await page.goto(`/tms/tours/${tourId}`);
  await page.getByRole('tab', { name: 'Маршрут', exact: true }).click();
  await expect(page.getByText('Маршрут алга')).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^(Маршрутын загвар|Маршрут эхлүүлэх|Маршрут засах)/ }),
  ).toHaveCount(0);
};

test('a member who may not change tours sees the builder read-only and is refused', async ({
  api,
  browser,
  baseURL,
  pluginURL,
  tms,
}, info) => {
  const tour = await tms.tours.create({
    code: `RO${unique()}`.toUpperCase(),
    name: `Хөвсгөл ${unique()}`,
    durationDays: 1,
    currency: 'MNT',
  });

  const email = `staff-${unique()}@example.test`;
  const password = 'Staff-member-pass-1';

  await api.users.invite({ email, password, fullName: 'Staff Member', role: 'member' });

  const context = await browser.newContext({
    baseURL,
    storageState: {
      cookies: [],
      origins: [
        { origin: baseURL ?? '', localStorage: [{ name: 'erxes:ui:language', value: '"mn"' }] },
      ],
    },
  });

  const staff = coreClient(context.request, baseURL);

  await staff.auth.signIn({ email, password });
  await staff.auth.onboarded({ language: 'mn' });

  const page = await context.newPage();

  await page.goto('/tms/tours');
  await expect(page.getByRole('row').filter({ hasText: tour.name })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Шинэ аялал' })).toHaveCount(0);
  await page.goto(`/tms/tours/${tour.id}/builder`);
  await expect(page.locator('header').getByText('Зөвхөн харах')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toBeDisabled();
  // Selects and the form's buttons are off too, and Save shows no loading state.
  await expect(page.getByRole('combobox', { name: 'Үнийн хэлбэр' })).toHaveAttribute(
    'data-disabled',
    '',
  );
  const save = page.getByRole('button', { name: 'Үндсэн мэдээлэл хадгалах' });
  await expect(save).toBeDisabled();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

  await pickLanguage(page, 'Англи');
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Хүндрэл' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Англи орчуулга хадгалах' })).toBeDisabled();

  const { token } = await staff.plugins.session({ name: 'tms' });

  const expectForbidden = async (method: string, json: Record<string, unknown>) => {
    const response = await context.request.post(`${pluginURL}/api/rpc/${method}`, {
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      data: { json },
    });

    expect(response.status()).toBe(403);
  };

  await expectForbidden('tours/create', { name: 'Not allowed', durationDays: 1, currency: 'MNT' });
  await expectForbidden('tourContent/saveTranslation', {
    tourId: tour.id,
    language: 'en',
    name: 'Not allowed',
    difficulty: 'Easy',
  });
  expect(await tms.tourContent.listTranslations({ tourId: tour.id })).toEqual([]);
  await expectForbidden('tours/update', { id: tour.id, summary: 'Not allowed' });
  expect((await tms.tours.get({ id: tour.id })).summary).toBe('');
  await page.goto(`/tms/tours/${tour.id}/builder?step=itinerary`);
  await expect(page.getByText('Маршрут алга')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Маршрутын загвар/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('readonly.png'), animations: 'disabled' });
  await checkDetail(page, tour.id);
  await page.goto('/tms/settings/itineraries');
  await expect(page).not.toHaveURL(/settings\/itineraries/);
  await expect(page.getByRole('button', { name: 'Шинэ загвар' })).toHaveCount(0);

  await expectForbidden('itineraryTemplates/save', {
    name: 'Blocked',
    durationDays: 1,
    contentLanguage: 'en',
    days: [{ dayNumber: 1, title: 'Test' }],
  });
  await context.close();
});
