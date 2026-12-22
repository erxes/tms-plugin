import { coreClient, expect, test, unique } from './fixtures.ts';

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

  await page.goto(`/tms/tours/${tour.id}/builder`);
  await expect(page.getByText('Та энэ аяллыг харах боломжтой')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toBeDisabled();
  // Selects and the form's buttons are off too, and Save shows no loading state.
  await expect(page.getByRole('combobox', { name: 'Үнийн хэлбэр' })).toHaveAttribute(
    'data-disabled',
    '',
  );
  const save = page.getByRole('button', { name: 'Үндсэн мэдээлэл хадгалах' });
  await expect(save).toBeDisabled();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

  await page.getByRole('button', { name: /^Англи/ }).click();
  await expect(page.getByRole('textbox', { name: 'Нэр' })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'Хүндрэл' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Англи орчуулга хадгалах' })).toBeDisabled();

  const { token } = await staff.plugins.session({ name: 'tms' });

  const denied = await context.request.post(`${pluginURL}/api/rpc/tourContent/saveTranslation`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { json: { tourId: tour.id, language: 'en', name: 'Not allowed', difficulty: 'Easy' } },
  });

  expect(denied.status()).toBe(403);
  expect(await tms.tourContent.listTranslations({ tourId: tour.id })).toEqual([]);

  const refused = await context.request.post(`${pluginURL}/api/rpc/tours/update`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: { json: { id: tour.id, summary: 'Not allowed' } },
  });

  expect(refused.status()).toBe(403);
  expect((await tms.tours.get({ id: tour.id })).summary).toBe('');
  await page.goto(`/tms/tours/${tour.id}/builder?step=itinerary`);
  await expect(page.getByText('Маршрут алга')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Маршрутын загвар/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('readonly.png'), animations: 'disabled' });
  await page.goto('/tms/settings/itineraries');
  await expect(page).not.toHaveURL(/settings\/itineraries/);
  await expect(page.getByRole('button', { name: 'Шинэ загвар' })).toHaveCount(0);

  const blocked = await context.request.post(`${pluginURL}/api/rpc/itineraryTemplates/save`, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    data: {
      json: {
        name: 'Blocked',
        durationDays: 1,
        contentLanguage: 'en',
        days: [{ dayNumber: 1, title: 'Test' }],
      },
    },
  });

  expect(blocked.status()).toBe(403);
  await context.close();
});
