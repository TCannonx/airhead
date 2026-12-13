import { euro } from '../../lib/ai/usage';
import { readLabs } from '../../lib/labs';
import { readNotifSettings } from '../../lib/notifications/settings';
import type { SettingsRow } from '../../lib/schemas/records';
import type { SyncStatus } from '../../lib/sync/types';
import { readWorkSettings } from '../../lib/work/settings';
import { agoText } from '../sync/labels';

/** What each row's current value is worked out from (all real data, see useSettingsSummary). */
export interface SettingsSummaryInput {
  /** undefined while loading; null when the user has no settings row yet (defaults apply). */
  settings: SettingsRow | null | undefined;
  /** Signed-in email; null in local mode. */
  email: string | null;
  /** Linked (read-only iCal) calendars; undefined while loading. */
  calendars: number | undefined;
  /** Null when nothing syncs (local mode). */
  sync: SyncStatus | null;
  /** Whether any device gets push notifications; undefined while loading. */
  notificationsOn: boolean | undefined;
  /** AI spend so far this month in euros; null when unknown (offline, local mode). */
  monthSpend: number | null;
  /** Live capture tokens: undefined while loading, null without a server, 'error' if the list failed. */
  tokens: number | null | undefined | 'error';
  /** Live folders and quick facts (Task 21.6); undefined while loading. */
  folders: number | undefined;
  facts: number | undefined;
  now: Date;
}

export type SettingsGroup = 'top' | 'brain' | 'day' | 'data';

export interface SettingsEntry {
  path: string;
  title: string;
  group: SettingsGroup;
  keywords: string[];
  value: (s: SettingsSummaryInput) => string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const euros = (n: number) => (Number.isInteger(n) ? `€${n}` : euro(n));

export function aiCap(s: SettingsSummaryInput): number | null {
  const cap = s.settings?.data.ai_monthly_cap_eur;
  return typeof cap === 'number' && cap > 0 ? cap : null;
}

export const SETTINGS_INDEX: SettingsEntry[] = [
  {
    path: '/settings/account',
    title: 'Account',
    group: 'top',
    keywords: [
      'sign in',
      'sign out',
      'email',
      'face id',
      'app lock',
      'security',
      'devices',
      'passkey',
    ],
    value: (s) => s.email ?? 'This device only',
  },
  {
    path: '/settings/ai',
    title: 'Airhead and AI',
    group: 'brain',
    keywords: [
      'budget',
      'limit',
      'cap',
      'cost',
      'spend',
      'usage',
      'memory',
      'facts',
      'remember',
      'filing',
      'folders',
      'questions',
    ],
    value: (s) => {
      if (s.settings === undefined) return '';
      const cap = aiCap(s);
      if (cap === null) return 'No limit';
      return s.monthSpend === null
        ? `${euros(cap)} limit`
        : `${euro(s.monthSpend)} of ${euros(cap)} this month`;
    },
  },
  {
    path: '/settings/folders',
    title: 'Folders and quick facts',
    group: 'brain',
    keywords: ['folders', 'facts', 'door code', 'wifi'],
    value: (s) =>
      s.folders === undefined || s.facts === undefined
        ? ''
        : `${plural(s.folders, 'folder')} · ${plural(s.facts, 'quick fact')}`,
  },
  {
    path: '/settings/capture',
    title: 'Capture shortcuts',
    group: 'brain',
    keywords: ['token', 'shortcut', 'ios', 'siri', 'back tap', 'bookmarklet', 'share'],
    value: (s) =>
      s.tokens === undefined
        ? ''
        : s.tokens === null
          ? 'Bookmarklet'
          : s.tokens === 'error'
            ? 'Couldn’t check'
            : s.tokens === 0
              ? 'None yet'
              : plural(s.tokens, 'token'),
  },
  {
    path: '/settings/notifications',
    title: 'Notifications',
    group: 'day',
    keywords: [
      'push',
      'brief',
      'morning',
      'reminders',
      'today',
      'plan',
      'evening',
      'window',
      'quiet',
      'quiet hours',
      'do not disturb',
      'weekly review',
      'evening review',
    ],
    value: (s) =>
      s.notificationsOn === undefined || s.settings === undefined
        ? ''
        : s.notificationsOn
          ? `On · brief ${readNotifSettings(s.settings).brief_time}`
          : 'Off',
  },
  {
    path: '/settings/calendars',
    title: 'Calendars',
    group: 'day',
    keywords: ['ical', 'linked', 'subscribe', 'sharing', 'us calendar', 'prep', 'feed'],
    value: (s) =>
      s.calendars === undefined ? '' : s.calendars === 0 ? 'None linked' : `${s.calendars} linked`,
  },
  {
    path: '/settings/work',
    title: 'Work and leave',
    group: 'day',
    keywords: ['entitlement', 'holiday', 'location', 'office', 'wfh', 'leave', 'hours', 'days off'],
    value: (s) => {
      if (s.settings === undefined) return '';
      const w = readWorkSettings(s.settings);
      return `${plural(w.entitlement, 'day')} leave · ${plural(w.working_days.length, 'day')} a week`;
    },
  },
  {
    path: '/settings/data',
    title: 'Export, backup, sync',
    group: 'data',
    keywords: ['export', 'backup', 'download', 'sync', 'version', 'update', 'design kit'],
    value: (s) => {
      if (!s.sync) return 'This device only';
      if (s.sync.state === 'offline') return 'Offline';
      if (s.sync.state === 'error') return 'Sync problem';
      if (s.sync.state === 'syncing') return 'Syncing…';
      if (!s.sync.lastSyncedAt) return 'Not synced yet';
      return `Synced ${agoText(s.sync.lastSyncedAt, s.now.getTime())}`;
    },
  },
  {
    path: '/settings/labs',
    title: 'Labs',
    group: 'data',
    keywords: [
      'experimental',
      'scout',
      'insights',
      'pages',
      'topics',
      'check-up',
      'planner',
      'weekly review',
    ],
    value: (s) => {
      if (s.settings === undefined) return '';
      const on = Object.values(readLabs(s.settings?.data)).filter(Boolean).length;
      return on === 0 ? 'All off' : `${on} on`;
    },
  },
];

export const GROUP_TITLES: Record<Exclude<SettingsGroup, 'top'>, string> = {
  brain: 'Your second brain',
  day: 'Your day',
  data: 'Data and more',
};

/** Rows whose title or a keyword contains the text (case-insensitive). Empty text matches nothing. */
export function searchSettings(query: string): SettingsEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SETTINGS_INDEX.filter(
    (e) => e.title.toLowerCase().includes(q) || e.keywords.some((k) => k.includes(q)),
  );
}
