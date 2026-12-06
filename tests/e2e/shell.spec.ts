import { expect, test } from '@playwright/test';
import { labsOn } from './pageChecks.ts';

// Task 11.U1, 20.2: the app shell. Phone: bottom tab bar (plus the Settings gear
// in the top bar of Capture, Today and Library). iPad and desktop: sidebar. Dark mode reaches the shell.

const TABS = ['Capture', 'Today', 'Library', 'Ask'];

test.describe('phone (390 x 844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the tab bar navigates between the four tabs', async ({ page }) => {
    await page.goto('/');
    const tabs = page.getByRole('navigation', { name: 'Tabs' });
    await expect(tabs).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sidebar' })).toHaveCount(0);
    for (const name of TABS) {
      await tabs.getByRole('link', { name }).click();
      await expect(page).toHaveURL(new RegExp(`/${name.toLowerCase()}$`));
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await expect(tabs.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    }
    // The tab bar sits at the bottom of the screen and every tab is at least 44 px tall.
    const box = await tabs.boundingBox();
    expect(box && box.y + box.height).toBeGreaterThan(800);
    for (const name of TABS) {
      const tab = await tabs.getByRole('link', { name }).boundingBox();
      expect(tab?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    // No Inbox or Insights tab, and no Calendar button in the top bar.
    await expect(tabs.getByRole('link', { name: 'Inbox' })).toHaveCount(0);
    await expect(tabs.getByRole('link', { name: 'Insights' })).toHaveCount(0);
    // Today still reaches Calendar, and the gear opens Settings.
    await tabs.getByRole('link', { name: 'Today' }).click();
    await page.getByRole('link', { name: 'Calendar ›' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
    await tabs.getByRole('link', { name: 'Capture' }).click();
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  });

  test('the large title moves into the top bar once scrolled away', async ({ page }) => {
    await page.goto('/settings/work');
    await expect(page.getByRole('heading', { level: 1, name: 'Work and leave' })).toBeVisible();
    await expect(page.getByTestId('compact-title')).toHaveCount(0);
    // The page is long only once the work settings have loaded.
    await expect(page.getByRole('button', { name: 'Save work settings' })).toBeVisible();
    await page.getByRole('main').evaluate((el) => el.scrollTo(0, 600));
    await expect(page.getByTestId('compact-title')).toHaveText('Work and leave');
    await page.getByRole('main').evaluate((el) => el.scrollTo(0, 0));
    await expect(page.getByTestId('compact-title')).toHaveCount(0);
  });
});

test.describe('desktop (1440 x 900)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the sidebar navigates, in the same order, with Settings last', async ({ page }) => {
    await page.goto('/');
    const sidebar = page.getByRole('navigation', { name: 'Sidebar' });
    await expect(sidebar).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Tabs' })).toHaveCount(0);
    await expect(sidebar.getByRole('link')).toHaveText([
      'Capture',
      'Today',
      'Suggestions',
      'Calendar',
      'Library',
      'Ask',
      'Settings',
    ]);
    for (const name of [
      'Today',
      'Suggestions',
      'Calendar',
      'Library',
      'Ask',
      'Settings',
      'Capture',
    ]) {
      await sidebar.getByRole('link', { name }).click();
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await expect(sidebar.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    }
  });
});

test.describe('phone, nothing waiting (final review I4)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Today still leads to Done by Airhead, and Suggestions goes back to Today', async ({
    page,
  }) => {
    await page.goto('/today');
    await page.getByRole('link', { name: 'Nothing needs you · Done by Airhead' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Done by Airhead' })).toBeVisible();
    await page
      .getByRole('main')
      .getByRole('link', { name: /Suggestions/ })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Suggestions' })).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Done by Airhead this week · no changes yet' }),
    ).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: /Today/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  });
});

test('/inbox redirects to Suggestions (Task 20.2)', async ({ page }) => {
  await page.goto('/inbox');
  await expect(page).toHaveURL(/\/suggestions$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Suggestions' })).toBeVisible();
});

test('Insights opens from the Labs page once its Lab is on (Task 20.2)', async ({ page }) => {
  await page.goto('/settings/labs');
  await expect(page.getByRole('link', { name: 'Open Insights' })).toHaveCount(0);
  await labsOn(page, 'Insights and AI costs');
  await page.getByRole('link', { name: 'Open Insights' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
});

test('Weekly review alone opens its review on Insights (final review I2)', async ({ page }) => {
  await labsOn(page, 'Weekly review');
  await page.getByRole('link', { name: 'Open the weekly review' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Insights' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'This week' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Patterns' })).toHaveCount(0);
});

test('a Lab that is off sends /insights to the Labs page (Task 20.1)', async ({ page }) => {
  await page.goto('/insights');
  await expect(page).toHaveURL(/\/settings\/labs$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Labs' })).toBeVisible();
});

test.describe('dark mode', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 390, height: 844 } });

  test('the shell and pages use the dark tokens', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    const canvas = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(canvas).toBe('rgb(0, 0, 0)');
    const heading = await page
      .getByRole('heading', { level: 1, name: 'Settings' })
      .evaluate((el) => getComputedStyle(el).color);
    expect(heading).toBe('rgb(242, 242, 247)');
  });
});
