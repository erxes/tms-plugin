import { expect, test, unique } from './fixtures.ts';
import { inDays } from './tours.ts';

test('a saved departure view appears in the sidebar and reopens its filters', async ({
  api,
  page,
  tms,
}) => {
  const code = `VIEW${unique()}`.toUpperCase();
  const title = `Хуваарийн шүүлтүүр ${code}`;
  const tour = await tms.tours.create({ code, name: code, currency: 'MNT', durationDays: 1 });

  const departure = await tms.departures.create({
    tourId: tour.id,
    startDate: inDays(45),
    capacity: 4,
  });

  const filter = JSON.stringify({
    match: 'all',
    rules: [{ path: 'subject.capacity', op: 'eq', value: 4 }],
  });

  const params = new URLSearchParams({ advanced: filter, searchValue: code });

  try {
    await page.goto(`/tms/departures?${params}`);
    await page.getByRole('button', { name: 'Шинэ харагдац', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Шинэ харагдац' });

    await dialog.getByRole('textbox', { name: 'Нэр' }).fill(title);
    await dialog.getByRole('button', { name: 'Харагдац хадгалах', exact: true }).click();

    const shortcut = page.getByRole('link', { name: title, exact: true });

    const departureItem = page.getByRole('listitem').filter({
      has: page.getByRole('link', { name: 'Хуваарь', exact: true }),
    });

    await expect(shortcut).toHaveAttribute('aria-current', 'page');
    await expect(departureItem.getByRole('link', { name: title, exact: true })).toBeVisible();
    await departureItem.getByRole('button', { name: 'Хадгалсан харагдацыг харуулах' }).click();
    await page.getByRole('link', { name: 'Аялал', exact: true }).click();
    await shortcut.click();

    const url = new URL(page.url());

    expect(url.pathname).toBe('/tms/departures');
    expect(url.searchParams.get('searchValue')).toBe(code);
    expect(url.searchParams.get('advanced')).toBe(filter);
    await expect(
      page.getByRole('table').getByRole('row').filter({ hasText: departure.code }),
    ).toBeVisible();
    await page.reload();
    await expect(shortcut).toHaveAttribute('aria-current', 'page');
  } finally {
    const { data } = await api.views.list({ recordType: 'tms:departure' });
    const saved = data.find((view) => view.name === title);

    if (saved) await api.views.remove({ id: saved.id });
  }
});

test('a list leaves out the filter of the list it hands over to', async ({ page }) => {
  const advanced = JSON.stringify({
    match: 'all',
    rules: [{ path: 'subject.capacity', op: 'eq', value: 4 }],
  });

  const listed = page.waitForResponse((response) => response.url().includes('/tours/list'));

  await page.goto(`/tms/tours?${new URLSearchParams({ advanced })}`);
  expect((await listed).status()).toBe(200);
});
