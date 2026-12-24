import type { Locator, Page } from '@playwright/test';

/**
 * Runs an action of the open record: its next step is a button beside the menu, the rest sit
 * in the "Бусад үйлдэл" menu, which is waited on to close: while it animates out it hands focus
 * back to its button, away from what the spec does next.
 */
export const act = async (page: Page, action: string) => {
  const next = page.getByRole('button', { name: action, exact: true }).first();
  const more = page.getByRole('button', { name: 'Бусад үйлдэл' }).first();

  await next.or(more).first().waitFor();

  if (await next.isVisible()) {
    await next.click();

    return;
  }

  await more.click();
  await page.getByRole('menuitem', { name: action }).click();
  await page.getByRole('menu').waitFor({ state: 'hidden' });
};

/** Runs an action from the "…" menu at the start of a list's row or a card. */
export const actOnRow = async (page: Page, row: Locator, action: string, menu = 'Үйлдэл') => {
  // A card may hold others, each with its own menu; the row's comes first.
  await row.getByRole('button', { name: menu, exact: true }).first().click();

  const item = page.getByRole('option', { name: action, exact: true });

  // While the menu animates out it holds the focus, and Escape, from what the spec does next.
  await item.click();
  await item.waitFor({ state: 'hidden' });
};

/** The side panel a list or card opens its form in; a toast is a dialog too, without a form. */
export const formPanel = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.locator('form') });

/** The tab row of the record shown last (the side panel over a page). */
const tabRow = (page: Page) => page.getByRole('tablist', { name: 'Бичлэгийн навигаци' }).last();

/** The tab names of the record shown last, with those "+N бусад" keeps. */
export const tabsOf = async (page: Page) => {
  const row = tabRow(page);

  await row.waitFor();

  const shown = await row.getByRole('tab').allTextContents();
  const more = row.locator('xpath=..').getByRole('button', { name: /бусад/ });

  if (!(await more.isVisible())) return shown;

  // The menu opens a moment after the click: read it once it shows, and leave it closed, so the
  // next click on "+N бусад" opens it again instead of closing it.
  const menu = page.getByRole('menu');

  await more.click();
  await menu.waitFor();

  const kept = await menu.getByRole('menuitem').allTextContents();

  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });

  return [...shown, ...kept];
};

/**
 * Opens a tab of the record shown last, from its tab row or from "+N бусад", where a narrow
 * record keeps the rest.
 */
export const openTab = async (page: Page, tab: string) => {
  const row = tabRow(page);
  const shown = row.getByRole('tab', { name: tab, exact: true });

  await row.waitFor();

  if (await shown.isVisible()) {
    await shown.click();

    return;
  }

  await row.locator('xpath=..').getByRole('button', { name: /бусад/ }).click();
  await page.getByRole('menuitem', { name: tab, exact: true }).click();
};

/**
 * A date field by its row's label. erxes-ui's date input doesn't take the row's label as its
 * name (a core gap), so it is found inside the row.
 */
const dateField = (page: Page, label: string) =>
  page
    .getByText(new RegExp(`^${label}( \\*)?$`))
    .locator('xpath=ancestor::div[contains(@class, "grid-cols-field")][1]')
    .getByRole('textbox');

/** Types a day (YYYY-MM-DD) into a date field and leaves it. */
export const pickDay = async (page: Page, label: string, day: string) => {
  await dateField(page, label).fill(day);
  await dateField(page, label).press('Tab');
};

/**
 * Opens a new record in core's side panel with its button, which the panel takes as its title, and
 * names it there. The panel is found by that title: the record saved before may still show while
 * the new draft opens.
 */
export const nameNew = async (page: Page, title: string, name: string) => {
  await page.getByRole('button', { name: title }).click();
  await page
    .getByRole('complementary')
    .filter({ has: page.getByRole('heading', { name: title }) })
    .getByRole('textbox', { name: 'Нэр', exact: true })
    .fill(name);
};

/** The select above a form's words: the language they are filled in. */
export const languageSelect = (page: Page) => page.getByRole('combobox', { name: /^Хэл/ });

export const pickLanguage = async (page: Page, language: 'Монгол' | 'Англи') => {
  await languageSelect(page).click();
  await page.getByRole('option', { name: new RegExp(`^${language}`) }).click();
};
