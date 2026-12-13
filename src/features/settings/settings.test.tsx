import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import type { Services } from '../../lib/auth/types';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { updateSettingsData } from '../../lib/db/settings';
import type { SettingsRow } from '../../lib/schemas/records';
import { ALL_LABS_ON } from '../../test/labs';
import { AppLockProvider } from '../applock/AppLockProvider';
import { SETTINGS_INDEX, searchSettings, type SettingsSummaryInput } from './settingsIndex';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

function setup(path: string, services: Services = localServices()) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
  return render(
    <AuthProvider services={services}>
      <DataProvider userId={U}>
        <AppLockProvider>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
        </AppLockProvider>
      </DataProvider>
    </AuthProvider>,
  );
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

const NOW = new Date('2026-12-06T12:00:00.000Z');
const row = (data: Record<string, unknown>) => ({ data }) as unknown as SettingsRow;
const input = (over: Partial<SettingsSummaryInput> = {}): SettingsSummaryInput => ({
  settings: null,
  email: null,
  calendars: 0,
  sync: null,
  notificationsOn: false,
  monthSpend: null,
  tokens: null,
  folders: 0,
  facts: 0,
  now: NOW,
  ...over,
});
const entry = (path: string) => {
  const e = SETTINGS_INDEX.find((x) => x.path === path);
  if (!e) throw new Error(path);
  return e;
};

describe('Settings overview (Task 20.7)', () => {
  it('overview shows search, account card, status row, then three groups in order', async () => {
    const minutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    setup('/settings', {
      ...localServices(),
      systemStatus: {
        fetch: () =>
          Promise.resolve({
            jobs: [],
            last_sorted_at: minutesAgo,
            last_run_at: minutesAgo,
            ai_spend_month_eur: 0,
          }),
      },
    });
    const search = await screen.findByRole('searchbox', { name: 'Search settings' });
    const account = screen.getByRole('link', { name: /^Account/ });
    const status = await screen.findByText('All systems working');
    const groups = ['Your second brain', 'Your day', 'Data and more'].map((t) =>
      screen.getByRole('heading', { level: 2, name: t }),
    );
    const order = [search, account, status, ...groups];
    for (let i = 1; i < order.length; i++) {
      const before = order[i - 1] as HTMLElement;
      const after = order[i] as HTMLElement;
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    const inGroup = (title: string) => {
      const section = screen
        .getByRole('heading', { name: title })
        .closest('section') as HTMLElement;
      return within(section)
        .getAllByRole('link')
        .map((l) => l.getAttribute('href'));
    };
    // Task 21.6: Folders and quick facts sits between Airhead and AI and Capture shortcuts.
    expect(inGroup('Your second brain')).toEqual([
      '/settings/ai',
      '/settings/folders',
      '/settings/capture',
    ]);
    expect(inGroup('Your day')).toEqual([
      '/settings/notifications',
      '/settings/calendars',
      '/settings/work',
    ]);
    expect(inGroup('Data and more')).toEqual(['/settings/data', '/settings/labs']);
  });

  it('every row shows its current value', async () => {
    setup('/settings');
    await screen.findByRole('searchbox', { name: 'Search settings' });
    for (const e of SETTINGS_INDEX) {
      const link = screen.getByRole('link', { name: new RegExp(`^${e.title}`) });
      expect(link).toHaveAttribute('href', e.path);
      await waitFor(() => {
        const value = link.textContent?.slice(e.title.length).trim();
        expect(value, e.title).toBeTruthy();
      });
    }
    expect(screen.getByRole('link', { name: /^Account/ })).toHaveTextContent('This device only');
    expect(screen.getByRole('link', { name: /^Labs/ })).toHaveTextContent('All off');
  });

  it('values follow the stored settings', async () => {
    await updateSettingsData(db(), U, {
      labs: { scout: true, insights: true },
      ai_monthly_cap_eur: 10,
    });
    setup('/settings');
    expect(await screen.findByRole('link', { name: /^Labs\s*2 on/ })).toBeVisible();
    expect(screen.getByRole('link', { name: /^Airhead and AI/ })).toHaveTextContent('€10 limit');
  });

  it('search "zebra" finds nothing; "budget" finds Airhead and AI; "face id" finds Account', async () => {
    const user = userEvent.setup();
    setup('/settings');
    const box = await screen.findByRole('searchbox', { name: 'Search settings' });
    await user.type(box, 'zebra');
    expect(await screen.findByText('Nothing found')).toBeVisible();
    expect(within(screen.getByRole('main')).queryByRole('link')).not.toBeInTheDocument();

    await user.clear(box);
    await user.type(box, 'BUDGET');
    const list = await screen.findByRole('list', { name: 'Matching settings' });
    expect(within(list).getAllByRole('link')).toHaveLength(1);
    expect(within(list).getByRole('link', { name: /^Airhead and AI/ })).toBeVisible();

    await user.clear(box);
    await user.type(box, 'face id');
    const account = within(await screen.findByRole('list', { name: 'Matching settings' }));
    expect(account.getByRole('link', { name: /^Account/ })).toHaveAttribute(
      'href',
      '/settings/account',
    );
    expect(searchSettings('   ')).toEqual([]);
  });

  it.each(['quiet', 'quiet hours', 'Do not disturb', 'weekly review', 'evening review'])(
    'searching "%s" finds Notifications (final review M6)',
    (q) => {
      expect(searchSettings(q).map((e) => e.path)).toContain('/settings/notifications');
    },
  );
});

/** Old section heading → the one sub-page that holds it. */
const HOMES: Record<string, string> = {
  Security: '/settings/account',
  Devices: '/settings/account',
  Notifications: '/settings/notifications',
  Today: '/settings/notifications',
  Sync: '/settings/data',
  'Your data': '/settings/data',
  Work: '/settings/work',
  'Prep reminders': '/settings/calendars',
  Sharing: '/settings/calendars',
  'Linked calendars': '/settings/calendars',
  'Capture from anywhere': '/settings/capture',
  Memory: '/settings/ai',
};

describe('Nothing removed, only moved (Task 20.7)', () => {
  it('nothing removed: each old section heading is rendered on exactly one sub-page', async () => {
    const found: Record<string, string[]> = {};
    for (const path of SETTINGS_INDEX.map((e) => e.path)) {
      const { unmount } = setup(path);
      await screen.findByRole('heading', { level: 1 });
      // Let the panels load.
      await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
      for (const name of Object.keys(HOMES)) {
        if (within(screen.getByRole('main')).queryAllByRole('heading', { name }).length) {
          (found[name] ??= []).push(path);
        }
      }
      unmount();
    }
    for (const [name, home] of Object.entries(HOMES)) {
      expect(found[name], name).toEqual([home]);
    }
  });

  it('every sub-page has a back link to Settings', async () => {
    for (const e of SETTINGS_INDEX) {
      const { unmount } = setup(e.path);
      await screen.findByRole('heading', { level: 1 });
      expect(
        within(screen.getByRole('main')).getByRole('link', { name: /Settings/ }),
      ).toHaveAttribute('href', '/settings');
      unmount();
    }
  });

  it('Scout and Check-up appear under Labs when their Lab is on', async () => {
    await updateSettingsData(db(), U, { labs: ALL_LABS_ON });
    setup('/settings/labs');
    expect(await screen.findByRole('heading', { name: 'Scout' })).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Check-up' })).toBeVisible();
    expect(screen.getByRole('link', { name: /evening review/i })).toHaveAttribute(
      'href',
      '/review',
    );
  });

  it('Scout, Check-up and the evening review link are hidden with their Labs off', async () => {
    setup('/settings/labs');
    await screen.findByRole('switch', { name: 'Scout ideas' });
    expect(screen.queryByRole('heading', { name: 'Scout' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Check-up' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /evening review/i })).not.toBeInTheDocument();
  });

  it('Work and leave holds the work settings, the leave link and the location picker', async () => {
    setup('/settings/work');
    expect(await screen.findByRole('button', { name: 'Save work settings' })).toBeVisible();
    expect(screen.getByRole('link', { name: /Leave and days off/ })).toHaveAttribute(
      'href',
      '/work',
    );
    expect(await screen.findByRole('button', { name: /^Work location:/ })).toBeVisible();
  });

  it('Account holds app lock (Face ID)', async () => {
    setup('/settings/account');
    expect(await screen.findByRole('heading', { name: 'Security' })).toBeVisible();
  });

  it('monthly AI budget is set from Airhead and AI', async () => {
    const user = userEvent.setup();
    setup('/settings/ai');
    const cap = await screen.findByLabelText('Monthly limit (€)');
    await user.clear(cap);
    await user.type(cap, '5');
    await user.click(screen.getByRole('button', { name: 'Save limit' }));
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data.ai_monthly_cap_eur).toBe(5),
    );
    // The field shows the saved limit again once the live query catches up; clear it after that.
    await waitFor(() => expect(cap).toHaveValue('5'));
    await user.clear(cap);
    await user.click(screen.getByRole('button', { name: 'Save limit' }));
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data.ai_monthly_cap_eur).toBeNull(),
    );
  });

  it('the budget shows this month against the limit', async () => {
    await updateSettingsData(db(), U, { ai_monthly_cap_eur: 10 });
    const usage = {
      monthRows: vi.fn(async () => [
        {
          task: 'sort_batch',
          tier: 'small' as const,
          model: 'm',
          cost_eur: 3.2,
          ok: true,
          error_code: null,
          created_at: new Date().toISOString(),
          input_tokens: 1,
          output_tokens: 1,
          cache_read_tokens: 0,
        },
      ]),
      prices: vi.fn(async () => []),
      savePrice: vi.fn(async () => {}),
    };
    setup('/settings/ai', { ...localServices(), usage });
    const bar = await screen.findByRole('progressbar', { name: 'AI spend this month' });
    expect(bar).toHaveAttribute('aria-valuenow', '3.2');
    expect(bar).toHaveAttribute('aria-valuemax', '10');
  });

  it('the overview shows the real month spend against the limit', async () => {
    await updateSettingsData(db(), U, { ai_monthly_cap_eur: 10 });
    const usage = {
      monthRows: vi.fn(async () => [
        {
          task: 'sort_batch',
          tier: 'small' as const,
          model: 'm',
          cost_eur: 3.2,
          ok: true,
          error_code: null,
          created_at: new Date().toISOString(),
          input_tokens: 1,
          output_tokens: 1,
          cache_read_tokens: 0,
        },
      ]),
      prices: vi.fn(async () => []),
      savePrice: vi.fn(async () => {}),
    };
    setup('/settings', { ...localServices(), usage });
    expect(await screen.findByText('€3.20 of €10 this month')).toBeVisible();
  });
});

describe('Folders and quick facts row (Task 21.6)', () => {
  it('search "door code" finds Folders and quick facts', async () => {
    const user = userEvent.setup();
    setup('/settings');
    const box = await screen.findByRole('searchbox', { name: 'Search settings' });
    await user.type(box, 'door code');
    const list = await screen.findByRole('list', { name: 'Matching settings' });
    expect(within(list).getAllByRole('link')).toHaveLength(1);
    expect(within(list).getByRole('link', { name: /^Folders and quick facts/ })).toHaveAttribute(
      'href',
      '/settings/folders',
    );
  });

  it('the row counts folders and quick facts', () => {
    const v = entry('/settings/folders').value;
    expect(v(input({ folders: 7, facts: 4 }))).toBe('7 folders · 4 quick facts');
    expect(v(input({ folders: 1, facts: 1 }))).toBe('1 folder · 1 quick fact');
    expect(v(input({ folders: undefined }))).toBe('');
  });

  it('Airhead and AI is found by filing, folders and questions', async () => {
    const ai = entry('/settings/ai');
    for (const k of ['filing', 'folders', 'questions']) expect(ai.keywords).toContain(k);
  });
});

describe('value() for each row (Task 20.7)', () => {
  it('Account: the email, or this device only', () => {
    expect(entry('/settings/account').value(input({ email: 'a@b.test' }))).toBe('a@b.test');
    expect(entry('/settings/account').value(input())).toBe('This device only');
  });

  it('Airhead and AI: spend of limit, limit alone, or no limit', () => {
    const v = entry('/settings/ai').value;
    expect(v(input({ settings: row({ ai_monthly_cap_eur: 10 }), monthSpend: 3.2 }))).toBe(
      '€3.20 of €10 this month',
    );
    expect(v(input({ settings: row({ ai_monthly_cap_eur: 7.5 }), monthSpend: 0 }))).toBe(
      '€0.00 of €7.50 this month',
    );
    expect(v(input({ settings: row({ ai_monthly_cap_eur: 10 }) }))).toBe('€10 limit');
    expect(v(input({ settings: row({ ai_monthly_cap_eur: null }), monthSpend: 3 }))).toBe(
      'No limit',
    );
    expect(v(input({ settings: row({ ai_monthly_cap_eur: 0 }) }))).toBe('No limit');
    expect(v(input())).toBe('No limit');
  });

  it('Capture shortcuts: tokens, none yet, the bookmarklet, loading and a failed check', () => {
    const v = entry('/settings/capture').value;
    expect(v(input({ tokens: undefined }))).toBe('');
    expect(v(input({ tokens: 'error' }))).toBe('Couldn’t check');
    expect(v(input({ tokens: 2 }))).toBe('2 tokens');
    expect(v(input({ tokens: 1 }))).toBe('1 token');
    expect(v(input({ tokens: 0 }))).toBe('None yet');
    expect(v(input())).toBe('Bookmarklet');
  });

  it('Notifications: On with the brief time, or Off', () => {
    const v = entry('/settings/notifications').value;
    expect(
      v(
        input({
          notificationsOn: true,
          settings: row({ notifications: { brief_time: '07:30' } }),
        }),
      ),
    ).toBe('On · brief 07:30');
    expect(v(input({ notificationsOn: true }))).toMatch(/^On · brief \d\d:\d\d$/);
    expect(v(input({ notificationsOn: false }))).toBe('Off');
  });

  it('Calendars: how many are linked', () => {
    const v = entry('/settings/calendars').value;
    expect(v(input({ calendars: 2 }))).toBe('2 linked');
    expect(v(input({ calendars: 0 }))).toBe('None linked');
  });

  it('Work and leave: entitlement and working days', () => {
    const v = entry('/settings/work').value;
    expect(
      v(input({ settings: row({ work: { entitlement: 25, working_days: [1, 2, 3, 4] } }) })),
    ).toBe('25 days leave · 4 days a week');
    expect(v(input())).toBe('21 days leave · 5 days a week');
  });

  it('Export, backup, sync: when it last synced', () => {
    const v = entry('/settings/data').value;
    const sync = (over: Record<string, unknown>) => ({
      state: 'idle' as const,
      pending: 0,
      lastSyncedAt: null,
      message: null,
      ...over,
    });
    const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
    expect(v(input({ sync: sync({ lastSyncedAt: ago(2) }) }))).toBe('Synced 2 min ago');
    expect(v(input({ sync: sync({ lastSyncedAt: ago(0) }) }))).toBe('Synced just now');
    expect(v(input({ sync: sync({ lastSyncedAt: ago(180) }) }))).toBe('Synced 3 h ago');
    expect(v(input({ sync: sync({}) }))).toBe('Not synced yet');
    expect(v(input({ sync: sync({ state: 'offline' }) }))).toBe('Offline');
    expect(v(input({ sync: sync({ state: 'syncing' }) }))).toBe('Syncing…');
    expect(v(input())).toBe('This device only');
  });

  it('Export, backup, sync: a failed sync says so', () => {
    const sync = {
      state: 'error' as const,
      pending: 1,
      lastSyncedAt: NOW.toISOString(),
      message: null,
    };
    expect(entry('/settings/data').value(input({ sync }))).toBe('Sync problem');
  });

  it('rows that need loaded data show nothing while it loads', () => {
    const loading = input({
      settings: undefined,
      calendars: undefined,
      notificationsOn: undefined,
      tokens: undefined,
    });
    for (const path of [
      '/settings/ai',
      '/settings/capture',
      '/settings/notifications',
      '/settings/calendars',
      '/settings/work',
      '/settings/labs',
    ]) {
      expect(entry(path).value(loading), path).toBe('');
    }
    // A user with no settings row yet is not loading: defaults apply.
    expect(entry('/settings/labs').value(input({ settings: null }))).toBe('All off');
  });

  it('Labs: how many are on, or all off', () => {
    const v = entry('/settings/labs').value;
    expect(
      v(input({ settings: row({ labs: { scout: true, insights: true, pages: false } }) })),
    ).toBe('2 on');
    expect(v(input({ settings: row({ labs: { scout: 'yes' } }) }))).toBe('All off');
    expect(v(input())).toBe('All off');
  });
});
