import type { IconName } from './Icon';

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
}

/** The four main tabs, in the order the design doc lists them. */
export const TABS: NavItem[] = [
  { to: '/capture', label: 'Capture', icon: 'capture' },
  { to: '/today', label: 'Today', icon: 'today' },
  { to: '/library', label: 'Library', icon: 'library' },
  { to: '/ask', label: 'Ask', icon: 'ask' },
];

/** Calendar: in the sidebar after Today; on the phone it opens from Today. */
export const CALENDAR: NavItem = { to: '/calendar', label: 'Calendar', icon: 'calendar' };

/** Suggestions: in the sidebar under Today, with the badge; on the phone it opens from Today. */
export const SUGGESTIONS: NavItem = { to: '/suggestions', label: 'Suggestions', icon: 'inbox' };

export const SETTINGS: NavItem = { to: '/settings', label: 'Settings', icon: 'settings' };
