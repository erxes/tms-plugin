import type { Page } from '@playwright/test';
import { expect, expectAccessible, test, unique } from './fixtures.ts';
import { itineraryEditor } from './itineraryEditor.ts';

// A classic scrollbar takes space from the centred editor when a section opens.
test.use({
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] });
  },
});

const openItinerary = async (page: Page, id: string, surface: string) => {
  if (surface === 'step five') await page.goto(`/tms/tours/${id}/builder?step=itinerary`);
  else {
    await page.goto(`/tms/tours/${id}`);
    await page.getByRole('tab', { name: 'Маршрут', exact: true }).click();
  }
};

for (const surface of ['step five', 'tour detail']) {
  test(
    surface + ' previews a template and only saves the edited copy on request',
    async ({ page, tms }, info) => {
      const name = `Тэрэлжийн маршрут ${unique()}`;

      const template = await tms.itineraryTemplates.save({
        name,
        durationDays: 2,
        contentLanguage: 'mn',
        notes: 'Гутлаа авчрах',
        days: [
          { dayNumber: 1, title: 'Улаанбаатар', meetingTime: '08:00' },
          { dayNumber: 1, title: 'Мэлхий хад', transport: 'Автобус' },
          { dayNumber: 2, title: 'Тэрэлж' },
        ],
      });

      const tour = await tms.tours.create({
        name,
        currency: 'MNT',
        durationDays: 2,
        contentLanguage: 'mn',
      });

      const draft = await tms.itineraries.createDraft({ tourId: tour.id });
      await page.setViewportSize({ width: 1540, height: 980 });

      await openItinerary(page, tour.id, surface);

      const editor = itineraryEditor(page);
      await expect(editor.titles(1)).toBeVisible();
      const before = await editor.titles(1).boundingBox();
      await editor.titles(1).fill('Хадгалаагүй');
      expect(await editor.titles(1).boundingBox()).toEqual(before);
      const dialog = page.getByRole('dialog');

      const choose = async () => {
        await page.getByRole('button', { name: /^Маршрутын загвар/ }).click();
        await page.getByPlaceholder('Хайх').fill(name);
        await page.getByRole('option', { name: new RegExp(name) }).click();
        await expect(dialog).toContainText('Улаанбаатар · Мэлхий хад');
      };

      await choose();
      await page.screenshot({ path: info.outputPath('preview.png'), animations: 'disabled' });
      await dialog.getByRole('button', { name: 'Цуцлах' }).click();
      await expect(editor.titles(1)).toHaveValue('Хадгалаагүй');
      await choose();
      await dialog.getByRole('button', { name: 'Загвар ашиглах' }).click();
      await expect(editor.titles(1).nth(1)).toHaveValue('Мэлхий хад');
      await editor.show(2);
      await expect(editor.titles(2)).toHaveValue('Тэрэлж');
      await expectAccessible(page);
      await page.screenshot({
        path: info.outputPath(surface === 'step five' ? 'step5.png' : 'detail.png'),
        animations: 'disabled',
      });
      await editor.titles(2).fill('Тэрэлжээс буцах');
      expect((await tms.itineraries.get({ id: draft.id })).days).toEqual([]);
      await editor.save.click();
      await expect(editor.edit).toBeVisible();
      await page.reload();

      if (surface === 'tour detail')
        await page.getByRole('tab', { name: 'Маршрут', exact: true }).click();
      await expect(page.getByText('Тэрэлжээс буцах', { exact: true }).first()).toBeVisible();
      expect(await tms.itineraries.get({ id: draft.id })).toMatchObject({
        notes: 'Гутлаа авчрах',
        days: [
          { title: 'Улаанбаатар', meetingTime: '08:00' },
          { title: 'Мэлхий хад', transport: 'Автобус' },
          { title: 'Тэрэлжээс буцах' },
        ],
      });
      expect((await tms.itineraryTemplates.get({ id: template.id })).days[2]?.title).toBe('Тэрэлж');

      if (surface === 'tour detail') {
        await editor.edit.click();
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(editor.titles(1).nth(1)).toHaveValue('Мэлхий хад');
        await editor.show(2);
        await expect(editor.titles(2)).toHaveValue('Тэрэлжээс буцах');
        await page.screenshot({
          path: info.outputPath('detail-mobile.png'),
          animations: 'disabled',
        });
      }
    },
  );

  test(
    surface + ' keeps the published itinerary when replacement is cancelled',
    async ({ page, tms }) => {
      const name = `Хангай ${unique()}`;
      await tms.itineraryTemplates.save({
        name,
        durationDays: 1,
        contentLanguage: 'mn',
        days: [{ dayNumber: 1, title: 'Хархорин' }],
      });
      const tour = await tms.tours.create({ name, currency: 'MNT', durationDays: 1 });
      const draft = await tms.itineraries.createDraft({ tourId: tour.id });
      await tms.itineraries.saveDays({
        id: draft.id,
        days: [{ dayNumber: 1, title: 'Орхоны хүрхрээ' }],
      });
      await tms.itineraries.publish({ id: draft.id });

      await openItinerary(page, tour.id, surface);

      await page.getByRole('button', { name: /^Маршрутын загвар/ }).click();
      await page.getByPlaceholder('Хайх').fill(name);
      await page.getByRole('option', { name: new RegExp(name) }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Загвар ашиглах' }).click();
      const editor = itineraryEditor(page);
      await expect(editor.titles(1)).toHaveValue('Хархорин');

      const panel =
        surface === 'tour detail' ? page.getByRole('tabpanel', { name: 'Маршрут' }) : page;

      await panel.getByRole('button', { name: 'Цуцлах', exact: true }).click();
      await expect(editor.edit).toBeVisible();
      await expect(page.getByText('Орхоны хүрхрээ', { exact: true })).toBeVisible();
      expect(await tms.itineraries.list({ tourId: tour.id })).toMatchObject([
        { id: draft.id, status: 'published' },
      ]);
    },
  );
}
