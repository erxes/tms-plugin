import { expect, type Locator, test } from '@playwright/test';
import { at, seeded, tourOf } from './helpers.ts';
import { office, openDate } from './staff.ts';
import { visitor } from './steps.ts';

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders(visitor());
});

// Layouts that held at one width and broke at another, in Mongolian, whose words run longest.

/** Each element's box, and whether its words overflow it. */
const boxesOf = async (elements: Locator) =>
  elements.evaluateAll((all) =>
    all.map((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();

      return { left, right, top, bottom, overflows: element.scrollWidth > element.clientWidth };
    }),
  );

for (const width of [768, 1280, 1440]) {
  test(`the booking steps’ names keep to their own columns at ${width} px`, async ({ page }) => {
    const { gobi } = seeded();
    const staff = await office(gobi);
    const date = await openDate(staff, tourOf(gobi, 'lake').id, 8);
    const steps = page.getByRole('navigation', { name: 'Захиалгын алхмууд' }).getByRole('listitem');

    await page.setViewportSize({ width, height: 900 });
    await page.goto(at(gobi, `/mn/book/${date.id}`));
    await expect(steps).toHaveCount(6);

    const columns = await boxesOf(steps);
    const names = await boxesOf(steps.locator('> span:last-child'));

    for (const [place, column] of columns.entries()) {
      const words = names[place];

      expect(words?.left).toBeGreaterThanOrEqual(column.left - 0.5);
      expect(words?.right).toBeLessThanOrEqual(column.right + 0.5);
      expect(words?.overflows).toBe(false);
    }
  });
}

for (const width of [390, 768, 1280, 1440]) {
  test(`the home page’s search fills its box at ${width} px`, async ({ page }) => {
    const { gobi } = seeded();
    const search = page.getByRole('search', { name: 'Аялал хайх' });

    await page.setViewportSize({ width, height: 900 });
    await page.goto(at(gobi, '/mn'));
    await expect(search.getByRole('button', { name: 'Хайх' })).toBeVisible();

    const [form] = await boxesOf(search.locator('form'));
    const controls = await boxesOf(search.locator('form > *'));
    const first = controls.at(0);
    const last = controls.at(-1);

    expect(controls.length).toBeGreaterThan(1);
    // The last control reaches the box's far edge: as much room after it as before the first.
    expect(
      Math.abs((form?.right ?? 0) - (last?.right ?? 0) - ((first?.left ?? 0) - (form?.left ?? 0))),
    ).toBeLessThan(1);

    if (width >= 1024) {
      // One row on a laptop.
      for (const control of controls) expect(control.top).toBeLessThan(first?.bottom ?? 0);
    } else {
      // The search words have a row of their own; the rest share the row under it, or stack.
      for (const control of controls.slice(1))
        expect(control.top).toBeGreaterThanOrEqual(first?.bottom ?? 0);
    }
  });
}
