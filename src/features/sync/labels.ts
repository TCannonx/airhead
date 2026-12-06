import { TZDate } from '@date-fns/tz';
import { format, isSameDay } from 'date-fns';
import { DEFAULT_TIME_ZONE } from '../../lib/rules';
import type { SyncStatus } from '../../lib/sync/types';

export function syncLabel(s: SyncStatus): string {
  const waiting = `${s.pending} waiting`;
  switch (s.state) {
    case 'syncing':
      return 'Syncing…';
    case 'offline':
      return s.pending ? `Offline · ${waiting}` : 'Offline';
    case 'error':
      return s.pending ? `${waiting} · will retry` : 'Not synced yet · will retry';
    default:
      return s.pending ? waiting : 'Synced';
  }
}

export function lastSyncedText(
  iso: string | null,
  now = new Date(),
  timeZone = DEFAULT_TIME_ZONE,
): string {
  if (!iso) return 'Never';
  const at = new TZDate(iso, timeZone);
  return isSameDay(at, new TZDate(now, timeZone))
    ? `Today at ${format(at, 'HH:mm')}`
    : format(at, "EEE d MMM 'at' HH:mm");
}

/** "just now", "2 min ago", "3 h ago", "2 d ago". */
export function agoText(iso: string, now: number): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
