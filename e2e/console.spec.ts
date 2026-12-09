import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

// The `errors` fixture lets no page problem pass: a script a sandboxed frame blocks, a Content
// Security Policy refusal and an uncaught error each fail a spec. The pages here are served by the
// browser's own router, so the checks need nothing from the stack.

const ORIGIN = 'https://console-check.test';

const serve = async (page: Page, html: string, policy?: string) => {
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      headers: policy ? { 'content-security-policy': policy } : {},
      body: `<!doctype html><html lang="en"><title>Check</title><body>${html}</body></html>`,
    }),
  );
  await page.goto(`${ORIGIN}/`);
};

/** The problems the fixture caught, once `count` are in; it then holds none, so the spec passes. */
const caught = async (errors: string[], count: number) => {
  await expect.poll(() => errors.length).toBe(count);

  return errors.splice(0);
};

test('reports a script that a sandboxed frame blocks', async ({ page, errors }) => {
  await serve(
    page,
    '<iframe sandbox srcdoc="<p>receipt</p><script>parent.x = 1</script>"></iframe>',
  );

  const [blocked] = await caught(errors, 1);

  expect(blocked).toMatch(/^console error: Blocked script execution in 'about:srcdoc'/);
});

test('reports a script the Content Security Policy refuses', async ({ page, errors }) => {
  await serve(page, '<script>document.title = "ran"</script>', "script-src 'nonce-only'");

  const [refused] = await caught(errors, 1);

  expect(refused).toMatch(/^console error: .*Content Security Policy/);
  await expect(page).toHaveTitle('Check');
});

test('reports an uncaught error in the page’s own script', async ({ page, errors }) => {
  await serve(page, '<script>throw new Error("a page bug")</script>');

  expect(await caught(errors, 1)).toEqual(['uncaught: a page bug']);
});
