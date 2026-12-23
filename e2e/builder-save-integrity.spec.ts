import type { Page } from '@playwright/test';
import type { Client } from '@tms/api';
import {
  type coreClient,
  expect,
  expectAccessible,
  expectRefused,
  test,
  unique,
} from './fixtures.ts';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const labels = (mn: boolean) => ({
  title: mn ? 'Гарчиг' : 'Title',
  dirty: mn ? 'Хадгалаагүй өөрчлөлт' : 'Unsaved changes',
  move: mn ? 'lake.png-г өмнө нь шилжүүлэх' : 'Move lake.png earlier',
  save: mn ? 'Маршрут хадгалах' : 'Save itinerary',
  edit: mn ? 'Маршрут засах' : 'Edit itinerary',
  stay: mn ? 'Үлдэх' : 'Stay',
});

const editor = (page: Page, mn: boolean) => {
  const names = labels(mn);
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  return {
    names,
    title: page.getByRole('textbox', { name: names.title, exact: true }).first(),
    dirty: page.getByText(names.dirty, { exact: true }),
    move: button(names.move),
    save: button(names.save),
    stay: button(names.stay),
    edit: button(names.edit),
  };
};

const syntheticDraft = async (page: Page, tms: Client) => {
  const tour = await tms.tours.create({
    name: `Save integrity ${unique()}`,
    durationDays: 1,
    currency: 'MNT',
  });

  const draft = await tms.itineraries.createDraft({ tourId: tour.id });

  await tms.itineraries.saveDays({ id: draft.id, days: [{ dayNumber: 1, title: 'Saved camp' }] });
  await page.goto(`/tms/tours/${tour.id}/builder?step=itinerary`);

  return draft;
};

const failedRequest = (errors: string[], procedure: string) => {
  const index = errors.findIndex(
    (error) => error.includes(procedure) && error.includes('ERR_TIMED_OUT'),
  );

  expect(index, 'the injected network timeout').toBeGreaterThanOrEqual(0);
  errors.splice(index, 1);
};

const addPictures = async (
  page: Page,
  tms: Client,
  api: ReturnType<typeof coreClient>,
  baseURL: string | undefined,
  itineraryId: string,
) => {
  const fileIds = [];

  for (const name of ['camp.png', 'lake.png']) {
    const { file, upload } = await api.files.createUpload({
      name,
      size: png.length,
      contentType: 'image/png',
    });

    const put = await page.request.fetch(new URL(upload.url, baseURL).href, {
      method: upload.method,
      headers: upload.headers,
      data: png,
    });

    expect(put.ok()).toBe(true);
    await api.files.complete({ id: file.id });
    await tms.dayMedia.add({
      itineraryId,
      dayNumber: 1,
      fileId: file.id,
      decorative: true,
    });
    fileIds.push(file.id);
  }

  return fileIds;
};

test('photo writes preserve unsubmitted text, and the save after a lost one finishes the itinerary', async ({
  page,
  tms,
  api,
  baseURL,
  errors,
}, info) => {
  const mn = info.project.name === 'dark';
  const view = editor(page, mn);

  if (mn) await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    (language) => localStorage.setItem('erxes:ui:language', JSON.stringify(language)),
    mn ? 'mn' : 'en',
  );

  const draft = await syntheticDraft(page, tms);
  const fileIds = await addPictures(page, tms, api, baseURL, draft.id);

  await page.reload();
  await view.title.fill('Revised camp');

  await view.move.click();
  await expect(view.move).toBeDisabled();
  expect((await tms.dayMedia.list({ itineraryId: draft.id })).map((row) => row.fileId)).toEqual(
    fileIds,
  );
  await expect(view.title).toHaveValue('Revised camp');
  await expect(view.dirty).toBeVisible();
  await view.title.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('dirty-after-gallery-save.png') });

  await page.locator('[data-step=publish]').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await view.stay.press('Enter');
  await expect(view.title).toHaveValue('Revised camp');

  await page.route('**/api/rpc/itineraries/saveDays', (route) => route.abort('timedout'), {
    times: 1,
  });
  await view.save.click();
  await expect
    .poll(() =>
      errors.some(
        (error) => error.includes('/itineraries/saveDays') && error.includes('ERR_TIMED_OUT'),
      ),
    )
    .toBe(true);
  await expect(page.getByRole('alert').first()).toBeVisible();
  failedRequest(errors, '/itineraries/saveDays');
  await expect(view.title).toHaveValue('Revised camp');
  await expect(tms.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    days: [{ title: 'Saved camp' }],
  });

  // The one day is written, so the save that goes through finishes the itinerary.
  await view.save.click();
  await expect(view.edit).toBeVisible();
  await expect(view.dirty).toBeHidden();
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath('finished-itinerary.png') });
  await expect
    .poll(() => tms.itineraries.get({ id: draft.id }))
    .toMatchObject({
      status: 'published',
      days: [{ title: 'Revised camp' }],
      pictureCount: 2,
    });
  expect((await tms.dayMedia.list({ itineraryId: draft.id })).map((row) => row.fileId)).toEqual(
    fileIds.toReversed(),
  );
});

test('a refused save preserves pending input after a second member updates the draft', async ({
  page,
  tms,
  errors,
}) => {
  const view = editor(page, true);
  const draft = await syntheticDraft(page, tms);

  await view.title.fill('Pending local text');
  await tms.itineraries.saveDays({
    id: draft.id,
    days: [{ dayNumber: 1, title: 'New saved text' }],
  });
  await view.save.click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Хадгалсан хөтөлбөр өөрчлөгдсөн' }),
  ).toBeVisible();
  const notifications = page.getByRole('region', { name: 'Мэдэгдлүүд' });
  await expect(notifications).toContainText('Хадгалсан хөтөлбөр өөрчлөгдсөн');
  await expect(notifications).not.toContainText('Өөрчлөлт хадгалагдлаа');
  expectRefused(errors, 409);
  await expect(view.title).toHaveValue('Pending local text');
  await expect(view.dirty).toBeVisible();
  await expect(tms.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    days: [{ title: 'New saved text' }],
  });
  await page.getByRole('button', { name: 'Хадгалсан өдрүүдийг дахин ачаалах' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Гарах', exact: true }).click();
  await expect(view.title).toHaveValue('New saved text');
  await expect(view.dirty).toBeHidden();
});

test('a failed photo upload preserves the pending title and gallery order', async ({
  page,
  tms,
  api,
  baseURL,
  errors,
}) => {
  const view = editor(page, true);
  const draft = await syntheticDraft(page, tms);
  const ids = await addPictures(page, tms, api, baseURL, draft.id);

  await page.reload();
  await view.title.fill('Pending title during failed reorder');
  const blocked = Promise.withResolvers<string>();

  await page.route('**/*', (route) => {
    const request = route.request();

    if (request.method() !== 'PUT') return route.fallback();

    blocked.resolve(new URL(request.url()).pathname);

    return route.abort('timedout');
  });
  await view.move.click();

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Зураг нэмэх', exact: true }).click(),
  ]);

  await chooser.setFiles({ name: 'failed.png', mimeType: 'image/png', buffer: png });
  const path = await blocked.promise;

  await expect
    .poll(() => errors.some((error) => error.includes(path) && error.includes('ERR_TIMED_OUT')))
    .toBe(true);
  await expect(page.getByRole('region', { name: 'Мэдэгдлүүд' })).toContainText(
    'Дараах зургийг байршуулж чадсангүй: failed.png',
  );
  failedRequest(errors, path);
  await expect(view.dirty).toBeVisible();
  await expect(view.title).toHaveValue('Pending title during failed reorder');
  expect((await tms.dayMedia.list({ itineraryId: draft.id })).map((row) => row.fileId)).toEqual(
    ids,
  );

  await view.save.click();
  await expect
    .poll(async () => (await tms.dayMedia.list({ itineraryId: draft.id })).map((row) => row.fileId))
    .toEqual(ids.toReversed());
  await expect(view.edit).toBeVisible();
  await expect(tms.itineraries.get({ id: draft.id })).resolves.toMatchObject({
    status: 'published',
    days: [{ title: 'Pending title during failed reorder' }],
  });
});

test('a lost answer to the finishing save still shows the itinerary the server finished', async ({
  page,
  tms,
  pluginURL,
  errors,
}) => {
  const view = editor(page, true);
  const draft = await syntheticDraft(page, tms);
  const publish = '/api/rpc/itineraries/publish';

  await page.route(
    `**${publish}`,
    async (route) => {
      const response = await route.fetch({ url: `${pluginURL}${publish}` });

      expect(response.ok()).toBe(true);
      await route.abort('timedout');
    },
    { times: 1 },
  );
  await view.save.click();
  await expect
    .poll(() =>
      errors.some(
        (error) => error.includes('/itineraries/publish') && error.includes('ERR_TIMED_OUT'),
      ),
    )
    .toBe(true);
  failedRequest(errors, '/itineraries/publish');
  const first = await tms.itineraries.get({ id: draft.id });

  expect(first.status).toBe('published');
  // The page reads what the server holds: the finished itinerary, once.
  await expect(view.edit).toBeVisible();
  await expect(tms.itineraries.list({ tourId: draft.tourId })).resolves.toMatchObject([
    {
      id: draft.id,
      status: 'published',
      publishedAt: first.publishedAt,
    },
  ]);
});
