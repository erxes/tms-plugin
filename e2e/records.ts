import type { Page } from '@playwright/test';

/** Picks an action from the open record's "Бусад үйлдэл" menu. */
export const act = async (page: Page, action: string) => {
  await page.getByRole('button', { name: 'Бусад үйлдэл' }).first().click();
  await page.getByRole('menuitem', { name: action }).click();
};

/**
 * Opens a tab of the record shown last (the side panel over a page), from its tab row or from
 * "+N бусад", where a narrow record keeps the rest.
 */
export const openTab = async (page: Page, tab: string) => {
  // Core names the row in English (a core gap).
  const row = page.getByRole('tablist', { name: 'Record navigation' }).last();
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
