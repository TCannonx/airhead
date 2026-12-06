import type { AirheadDb } from './db/db';

/** Open tasks past their due time. */
export async function overdueCount(db: AirheadDb, now = new Date()): Promise<number> {
  const iso = now.toISOString();
  return db.items
    .where('[type+status]')
    .equals(['task', 'open'])
    .filter((t) => !t.deleted_at && !!t.due_at && t.due_at < iso)
    .count();
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (n?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/** Sets or clears the badge; false when the browser has no Badging API. */
export async function applyBadge(count: number, nav: BadgeNavigator = navigator): Promise<boolean> {
  if (!nav.setAppBadge) return false;
  try {
    if (count > 0) await nav.setAppBadge(count);
    else await (nav.clearAppBadge ? nav.clearAppBadge() : nav.setAppBadge(0));
    return true;
  } catch {
    return false;
  }
}
