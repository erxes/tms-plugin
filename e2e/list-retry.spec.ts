import { expect, expectRefused, test, unique } from './fixtures.ts';

test('retry keeps loaded tours and resumes at the failed cursor', async ({
  page,
  tms,
  pluginURL,
  errors,
}) => {
  const search = `Аялал ${unique()}`;

  const create = (number: number) =>
    tms.tours.create({
      code: `R${unique()}`,
      name: `${search} ${number}`,
      durationDays: 1,
      currency: 'MNT',
    });

  const first = await create(1);
  const last = await create(2);
  let unavailable = true;

  // Use real one-row pages to reach the cursor without filling the organisation with tours.
  await page.route('**/api/rpc/tours/list**', async (route) => {
    const next = route.request().postData()?.includes(first.id);

    if (next && unavailable) {
      await route.fulfill({ status: 503, json: { message: 'Temporarily unavailable' } });

      return;
    }

    const response = await route.fetch({
      url: `${pluginURL}/api/rpc/tours/list`,
      postData: {
        json: {
          search,
          sort: { by: 'name', direction: 'asc' },
          limit: 1,
          cursor: next ? first.id : undefined,
        },
      },
    });

    await route.fulfill({ response });
  });
  await page.goto(`/tms/tours?searchValue=${encodeURIComponent(search)}&sort=name.asc`);
  const loaded = page.getByText(first.name, { exact: true });
  const retry = page.getByRole('button', { name: 'Дахин оролдох' });

  await expect(loaded).toBeVisible();
  await expect(retry).toBeVisible();
  await expect(loaded).toBeVisible();
  expectRefused(errors, 503);
  unavailable = false;
  await retry.click();
  await expect(page.getByText(last.name, { exact: true })).toBeVisible();
  await expect(loaded).toBeVisible();
  await expect(retry).toHaveCount(0);
});
