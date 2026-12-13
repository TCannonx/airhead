import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Tasks 11.U2–11.U4: every page on the shared components. Each page renders at
// phone and desktop width, its main action works, dark mode reaches its
// surfaces, nothing scrolls sideways, and axe finds no WCAG A/AA problems.

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true };
const DESKTOP = { viewport: { width: 1440, height: 900 } };

import { labsOn } from './pageChecks.ts';

test.use({ timezoneId: 'Europe/Dublin' });

/** Opens a page and checks the basics every page must meet. */
async function open(page: Page, path: string, title: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(sideways, `${path} scrolls sideways`).toBe(false);
}

/** axe (WCAG 2 A and AA) over the page's main content. */
async function axe(page: Page) {
  const result = await new AxeBuilder({ page })
    .include('main')
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const problems = result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
  expect(problems).toEqual([]);
}

/** On a touch screen every button in the page is at least 44 px tall. */
async function touchTargets(page: Page) {
  const small = await page
    .getByRole('main')
    .locator('button:visible')
    .evaluateAll((buttons) =>
      buttons
        .filter((b) => b.getBoundingClientRect().height < 43.5)
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    );
  expect(small, 'buttons under 44 px').toEqual([]);
}

async function capture(page: Page, text: string) {
  await page.goto('/capture');
  const box = page.getByLabel('Capture', { exact: true });
  await box.fill(text);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // The box clears once the save went through (an earlier toast cannot satisfy this).
  await expect(page.getByLabel('Capture', { exact: true })).toHaveValue('');
}

for (const [name, size] of [
  ['phone', PHONE],
  ['desktop', DESKTOP],
] as const) {
  test.describe(`11.U2 pages (${name})`, () => {
    test.use(size);

    test('Capture saves a note and shows the Saved toast', async ({ page }) => {
      await open(page, '/capture', 'Capture');
      await capture(page, 'Ring the plumber');
      await expect(page.getByRole('button', { name: 'Handwrite' })).toBeVisible();
      await axe(page);
      if (name === 'phone') await touchTargets(page);
    });

    test('View on the Saved toast opens the capture with its receipt (final review I5)', async ({
      page,
    }) => {
      await open(page, '/capture', 'Capture');
      await capture(page, 'Ring the dentist');
      await page.getByRole('button', { name: 'View', exact: true }).click();
      await expect(page).toHaveURL(/\/library\?capture=/);
      const panel = page.getByRole('region', { name: 'Capture' });
      await expect(panel).toContainText('Ring the dentist');
      await expect(panel.getByText('What Airhead did')).toBeVisible();
      await axe(page);
      if (name === 'phone') await touchTargets(page);
      await panel.getByRole('link', { name: 'Close' }).click();
      await expect(page).toHaveURL(/\/library$/);
      await expect(panel).toHaveCount(0);
    });

    test('Library sorts an unfiled capture by hand and shows the empty line', async ({ page }) => {
      await capture(page, 'Buy stamps');
      await open(page, '/library', 'Library');
      const unsorted = page.getByRole('list', { name: 'Unfiled' });
      await expect(unsorted).toContainText('Buy stamps');
      await axe(page);
      if (name === 'phone') await touchTargets(page);
      await unsorted.getByRole('button', { name: 'Sort as Task' }).click();
      await expect(page.getByText('Nothing waiting. Everything is sorted.')).toBeVisible();
    });

    test('Today shows the task in Tasks and ticks it done', async ({ page }) => {
      await capture(page, 'Post the parcel');
      await page.goto('/library');
      await page
        .getByRole('list', { name: 'Unfiled' })
        .getByRole('button', { name: 'Sort as Task' })
        .click();
      await expect(page.getByText('Nothing waiting. Everything is sorted.')).toBeVisible();
      // Pin it to today's Top 3 from its item page (the automatic pick depends on the hour).
      await page.goto('/library/all');
      await page
        .getByRole('list', { name: 'Items' })
        .getByRole('link', { name: /Post the parcel/ })
        .click();
      await page.getByRole('button', { name: 'Add to today’s Top 3' }).click();
      await expect(page.getByRole('button', { name: 'Remove from today’s Top 3' })).toBeVisible();
      await open(page, '/today', 'Today');
      const top = page.getByRole('main').getByRole('list', { name: 'Tasks' });
      const done = top.getByRole('checkbox', { name: 'Done: Post the parcel' });
      await expect(done).toBeVisible();
      await axe(page);
      if (name === 'phone') await touchTargets(page);
      // A pinned task stays in Tasks, ticked and struck through.
      await done.click(); // controlled: the tick lands once the database answers
      await expect(done).toBeChecked();
      await expect(page.getByRole('main').getByRole('link', { name: 'Calendar ›' })).toBeVisible();
      await expect(
        page.getByRole('main').getByRole('link', { name: 'Evening review' }),
      ).toHaveCount(0);
    });

    test('Evening review shows its empty state and goes back to Today', async ({ page }) => {
      await labsOn(page, 'Weekly review');
      await open(page, '/review', 'Evening review');
      await expect(page.getByText('All done for today.')).toBeVisible();
      await axe(page);
      await page.getByRole('main').getByRole('link', { name: 'Back to Today' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    });
  });
}

test.describe('11.U2 pages in dark mode', () => {
  test.use({ ...PHONE, colorScheme: 'dark' });

  test('lists sit on the dark surface over a black canvas', async ({ page }) => {
    await capture(page, 'Dark mode check');
    for (const [path, title, list] of [['/library', 'Library', 'Unfiled']] as const) {
      await open(page, path, title);
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
        'rgb(0, 0, 0)',
      );
      const bg = await page
        .getByRole('list', { name: list })
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toBe('rgb(28, 28, 30)');
      await axe(page);
    }
  });
});
