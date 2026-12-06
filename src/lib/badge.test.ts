import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyBadge, overdueCount } from './badge';
import { openUserDb } from './db/db';
import { newItem, save } from './db/repository';

const U = '11111111-1111-4111-8111-1111111111b1';
afterEach(async () => {
  await openUserDb(U).delete();
});

describe('app badge (Task 15.5)', () => {
  it('counts open tasks past their due time', async () => {
    const d = openUserDb(U);
    const now = new Date('2026-11-18T12:00:00Z');
    await save(
      d,
      'items',
      newItem(U, { type: 'task', title: 'Late', due_at: '2026-11-17T09:00:00Z' }),
    );
    await save(
      d,
      'items',
      newItem(U, { type: 'task', title: 'Later', due_at: '2026-11-19T09:00:00Z' }),
    );
    await save(
      d,
      'items',
      newItem(U, { type: 'task', title: 'Done', status: 'done', due_at: '2026-11-10T09:00:00Z' }),
    );
    expect(await overdueCount(d, now)).toBe(1);
    d.close();
  });

  it('sets, clears, or does nothing without the Badging API', async () => {
    const setAppBadge = vi.fn(() => Promise.resolve());
    const clearAppBadge = vi.fn(() => Promise.resolve());
    const nav = { setAppBadge, clearAppBadge } as unknown as Navigator;
    expect(await applyBadge(3, nav)).toBe(true);
    expect(setAppBadge).toHaveBeenCalledWith(3);
    expect(await applyBadge(0, nav)).toBe(true);
    expect(clearAppBadge).toHaveBeenCalled();
    expect(await applyBadge(3, {} as Navigator)).toBe(false);
  });
});
