import { expect, test } from '@playwright/test';
import { openLibrary, signIn } from './helpers.ts';

test('a capture made offline on one browser appears on the other after reconnecting', async ({
  browser,
}) => {
  const email = `e2e-capture-${Date.now()}@example.test`;
  const ctxA = await browser.newContext();
  const a = await ctxA.newPage();
  await signIn(a, email);
  const b = await (await browser.newContext()).newPage();
  await signIn(b, email);

  await ctxA.setOffline(true);
  const box = a.getByLabel('Capture', { exact: true });
  await box.fill('Door code for the shed is 4821 (captured offline)');
  await box.press('Enter');
  // Capture shows only the Saved toast; the waiting capture is listed in Library under Unfiled.
  await expect(a.getByText(/^Saved[.]/)).toBeVisible();

  // The status indicator shows the changes waiting on this device.
  await expect(a.getByText(/^Offline · \d+ waiting$/)).toBeVisible({ timeout: 15_000 });

  await openLibrary(b);

  // Still offline: B must not have it yet.
  await b.waitForTimeout(3_000);
  await expect(b.getByText('Door code for the shed is 4821 (captured offline)')).toHaveCount(0);

  await ctxA.setOffline(false);
  await a.evaluate(() => window.dispatchEvent(new Event('online')));

  // Within the plan's "within a minute of reconnecting" (Realtime makes it seconds).
  await expect(
    b
      .getByRole('list', { name: 'Unfiled' })
      .getByText('Door code for the shed is 4821 (captured offline)'),
  ).toBeVisible({ timeout: 60_000 });
  await expect(a.getByText('Synced', { exact: true })).toBeVisible({ timeout: 30_000 });
});
