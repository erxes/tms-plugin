import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { z } from 'zod';
import { SEED, SeededCompany } from './stack.ts';

/** The two companies stack.ts seeded; read when a test runs, after the setup wrote them. */
export const seeded = () => {
  const companies = z.array(SeededCompany).parse(JSON.parse(readFileSync(SEED, 'utf8')));
  const [gobi, steppe] = companies;

  if (!gobi || !steppe) throw new Error('stack.ts seeds two companies');

  return { companies, gobi, steppe };
};

export const at = (company: SeededCompany, path: string) => `http://${company.host}${path}`;

/** The seeded tour with this catalogue key (site/e2e/catalogue.ts). */
export const tourOf = (company: SeededCompany, key: string) => {
  const tour = company.tours.find((one) => one.key === key);

  if (!tour) throw new Error(`no tour ${key} for ${company.id}`);

  return tour;
};

/** What went wrong in the page: uncaught errors, console errors (a CSP refusal is one), 400+. */
export const watch = (page: Page) => {
  const problems: string[] = [];

  page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });

  return problems;
};

export const noSideScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(
    0,
  );
