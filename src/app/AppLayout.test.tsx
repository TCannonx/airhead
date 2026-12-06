import { act, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppLockProvider } from '../features/applock/AppLockProvider';
import { AuthProvider } from '../lib/auth/AuthProvider';
import { DataProvider } from '../lib/db/DataProvider';
import { LOCAL_USER_ID, localServices } from '../lib/auth/localAuth';
import { openUserDb } from '../lib/db/db';
import { newCapture, newItem, save } from '../lib/db/repository';
import { routes } from './routes';

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

function renderAt(width: number, path = '/capture') {
  setWidth(width);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <AuthProvider services={localServices()}>
      <DataProvider userId="00000000-0000-4000-8000-000000000001">
        <AppLockProvider>
          <RouterProvider router={router} />
        </AppLockProvider>
      </DataProvider>
    </AuthProvider>,
  );
}

const TABS = ['Capture', 'Today', 'Library', 'Ask'];

beforeEach(async () => {
  localStorage.clear();
  await openUserDb(LOCAL_USER_ID).delete();
});

describe('AppLayout', () => {
  it('phone shows four tabs in order', () => {
    renderAt(390);
    const tabs = screen.getByRole('navigation', { name: 'Tabs' });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(TABS);
    expect(screen.queryByRole('navigation', { name: 'Sidebar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Side panel' })).not.toBeInTheDocument();
    // Settings stays reachable from a visible button on the phone.
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
  });

  it('tablet sidebar has the four tabs, Suggestions, Calendar and Settings', () => {
    renderAt(1024);
    const sidebar = screen.getByRole('navigation', { name: 'Sidebar' });
    expect(
      within(sidebar)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Capture', 'Today', 'Suggestions', 'Calendar', 'Library', 'Ask', 'Settings']);
    expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Side panel' })).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('desktop (>= 1280 px): sidebar, main pane and right panel', () => {
    renderAt(1440);
    expect(screen.getByRole('navigation', { name: 'Sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Side panel' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
  });

  it('switches layout when the window is resized', () => {
    renderAt(390);
    expect(screen.getByRole('navigation', { name: 'Tabs' })).toBeInTheDocument();
    act(() => {
      setWidth(1440);
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.queryByRole('navigation', { name: 'Tabs' })).not.toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Side panel' })).toBeInTheDocument();
  });

  it('opens on Capture and marks the current tab', () => {
    renderAt(390, '/');
    expect(screen.getByRole('heading', { level: 1, name: 'Capture' })).toBeInTheDocument();
    const current = within(screen.getByRole('navigation', { name: 'Tabs' })).getByRole('link', {
      current: 'page',
    });
    expect(current).toHaveTextContent('Capture');
  });

  // Insights is a Lab, so its route is tested in labs.test.tsx.
  it.each(['Today', 'Library', 'Ask', 'Settings'])('routes to %s', (name) => {
    renderAt(1024, `/${name.toLowerCase()}`);
    expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument();
  });

  it('no Inbox or Insights tab', () => {
    renderAt(390);
    const tabs = screen.getByRole('navigation', { name: 'Tabs' });
    expect(within(tabs).queryByRole('link', { name: 'Inbox' })).not.toBeInTheDocument();
    expect(within(tabs).queryByRole('link', { name: 'Insights' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Calendar' })).not.toBeInTheDocument();
  });

  it.each(['/capture', '/today', '/library'])(
    'settings gear in the header on Capture, Today and Library (%s)',
    (path) => {
      renderAt(390, path);
      expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/settings');
    },
  );

  it.each(['/library/lists', '/library/trash', '/suggestions'])(
    'no settings gear on the phone off the three main pages (%s)',
    (path) => {
      renderAt(390, path);
      expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
    },
  );

  it('Today reaches Calendar from the Events header, not a header button', async () => {
    renderAt(390, '/today');
    expect(await screen.findByRole('link', { name: 'Calendar ›' })).toHaveAttribute(
      'href',
      '/calendar',
    );
    expect(screen.queryByRole('link', { name: 'Calendar' })).not.toBeInTheDocument();
  });

  it('badge counts suggestions and unfiled', async () => {
    const d2 = openUserDb(LOCAL_USER_ID);
    await save(d2, 'captures', newCapture(LOCAL_USER_ID, { text: 'ring the plumber' }));
    await save(
      d2,
      'items',
      newItem(LOCAL_USER_ID, { type: 'event', title: 'Dentist?', status: 'suggested' }),
    );
    renderAt(390);
    const tabs = screen.getByRole('navigation', { name: 'Tabs' });
    // The count is in the link's accessible name, since the badge itself is hidden.
    const today = await within(tabs).findByRole('link', { name: 'Today, 2 waiting' });
    expect(within(today).getByTestId('badge')).toHaveTextContent('2');
    expect(within(tabs).getByRole('link', { name: 'Library' })).not.toHaveTextContent('2');
  });

  it('sidebar Suggestions carries the badge and links to /suggestions', async () => {
    const d2 = openUserDb(LOCAL_USER_ID);
    await save(d2, 'captures', newCapture(LOCAL_USER_ID, { text: 'ring the plumber' }));
    renderAt(1024);
    const sidebar = screen.getByRole('navigation', { name: 'Sidebar' });
    const link = await within(sidebar).findByRole('link', { name: 'Suggestions, 1 waiting' });
    expect(link).toHaveAttribute('href', '/suggestions');
    expect(within(sidebar).getByRole('link', { name: 'Today' })).not.toHaveTextContent('1');
  });

  it('/inbox redirects to /suggestions', async () => {
    setWidth(1024);
    const router = createMemoryRouter(routes, { initialEntries: ['/inbox'] });
    render(
      <AuthProvider services={localServices()}>
        <DataProvider userId="00000000-0000-4000-8000-000000000001">
          <AppLockProvider>
            <RouterProvider router={router} />
          </AppLockProvider>
        </DataProvider>
      </AuthProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Suggestions' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/suggestions');
  });

  it('pages get the shared header: one h1 per page', () => {
    renderAt(1440, '/settings');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
