import type { Page } from '@playwright/test';

/**
 * The itinerary editor's parts: the rail of days and the one day on show. Its words are
 * Mongolian unless `mn` is false.
 */
export const itineraryEditor = (page: Page, mn = true) => {
  const rail = page.getByRole('navigation', { name: mn ? 'Өдөр' : 'Days', exact: true });
  const row = (n: number) => rail.getByRole('listitem').nth(n - 1);

  const day = (n: number) =>
    page.getByRole('region', { name: mn ? `${n}-р өдөр` : `Day ${n}`, exact: true });

  return {
    rail,
    /** A day's row in the rail: its number and, with room, its titles. */
    row,
    /** A day's fields, shown once `show` has picked it. */
    day,
    show: async (n: number) => {
      await row(n).getByRole('button').click();

      return day(n);
    },
    titles: (n: number) =>
      day(n).getByRole('textbox', { name: mn ? 'Гарчиг' : 'Title', exact: true }),
    save: page.getByRole('button', {
      name: mn ? 'Маршрут хадгалах' : 'Save itinerary',
      exact: true,
    }),
    edit: page.getByRole('button', { name: mn ? 'Маршрут засах' : 'Edit itinerary', exact: true }),
  };
};
