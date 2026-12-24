import type { Page } from '@playwright/test';

const WORDS = {
  mn: { display: 'Харагдац', calendar: 'Хуанли' },
  en: { display: 'Display', calendar: 'Calendar' },
};

/** Opens the resources list as its calendar, on the `date`'s week and narrowed to `search`. */
export const openResourceWeek = async (
  page: Page,
  { date, search, language = 'mn' }: { date?: string; search?: string; language?: 'mn' | 'en' },
) => {
  const query = new URLSearchParams({
    ...(date && { date }),
    ...(search && { searchValue: search }),
  });

  const words = WORDS[language];

  await page.goto(`/tms/resources?${query}`);
  await page.getByRole('button', { name: words.display, exact: true }).click();
  await page.getByRole('button', { name: words.calendar, exact: true }).click();
  await page.keyboard.press('Escape');
};
