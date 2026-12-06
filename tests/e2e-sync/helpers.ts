import { expect, type Page } from '@playwright/test';

/** Signs in through the real UI with email and password (the first call creates the account). */
export async function signIn(
  page: Page,
  email: string,
  password = 'e2e password 1234',
): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Capture' })).toBeVisible({
    timeout: 15_000,
  });
}

/** Captures text on the Capture screen and waits until the box is empty again. */
export async function capture(page: Page, text: string): Promise<void> {
  await page.getByRole('link', { name: 'Capture' }).first().click();
  const box = page.getByLabel('Capture', { exact: true });
  await box.fill(text);
  await box.press('Enter');
  // The box clears once the save went through (an earlier toast cannot satisfy this).
  await expect(page.getByLabel('Capture', { exact: true })).toHaveValue('');
}

/**
 * Opens Library (Task 20.6), where Unfiled, Sort now and To flesh out live,
 * without reloading, like openSuggestions.
 */
export async function openLibrary(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.history.pushState({}, '', '/library');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
}

/**
 * Opens the Suggestions page (Task 20.2) without reloading, so a stalled
 * network or a running sync is left alone. There is no Inbox tab any more.
 */
export async function openSuggestions(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.history.pushState({}, '', '/suggestions');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Suggestions' })).toBeVisible();
}

/**
 * Opens Done by Airhead (Task 20.4): what AI sorting applied this week, each
 * with Undo. Without reloading, so a running Sort now carries on.
 */
export async function openDone(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.history.pushState({}, '', '/suggestions/done');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Done by Airhead' })).toBeVisible();
}
