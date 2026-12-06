import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { updateSettingsData } from '../../lib/db/settings';
import { baseRecord, newCapture, save } from '../../lib/db/repository';
import { aiActionSchema } from '../../lib/schemas/records';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

function renderAt(path: string) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AuthProvider services={localServices()}>
      <DataProvider userId={U}>
        <AppLockProvider>
          <RouterProvider router={router} />
        </AppLockProvider>
      </DataProvider>
    </AuthProvider>,
  );
  return router;
}

/** A sorted capture whose only outcome is a settings change: it made no item. */
async function seed() {
  const d = db();
  await updateSettingsData(d, U, {
    work: { entitlement: 21, opening_used: { '2025-12-01': 11.5 } },
  });
  const cap = await save(
    d,
    'captures',
    newCapture(U, { text: 'I have 9.5 days left', status: 'sorted' }),
  );
  await save(
    d,
    'ai_actions',
    aiActionSchema.parse({
      ...baseRecord(U),
      capture_id: cap.id,
      kind: 'set_leave_remaining',
      status: 'applied',
      reason: null,
      summary: 'Leave left set to 9.5 days',
      quote: 'I have 9.5 days left',
      confidence: 0.9,
      payload: {},
      target_table: 'settings',
      target_id: U,
      before: { opening_used: null },
      after: { opening_used: { '2025-12-01': 11.5 } },
    }),
  );
  d.close();
  return cap;
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('Library capture panel (final review I5)', () => {
  it('shows the capture, its status and what Airhead did, with Undo', async () => {
    const cap = await seed();
    renderAt(`/library?capture=${cap.id}`);
    const panel = await screen.findByRole('region', { name: 'Capture' });
    expect(within(panel).getByText('I have 9.5 days left')).toBeVisible();
    expect(within(panel).getByText('Leave left set to 9.5 days', { exact: false })).toBeVisible();
    const receipt = await within(panel).findByRole('list', { name: 'What Airhead did' });
    expect(
      within(receipt).getByRole('button', { name: 'Undo: Leave left set to 9.5 days' }),
    ).toBeVisible();
  });

  it('Close goes back to Library', async () => {
    const cap = await seed();
    const router = renderAt(`/library?capture=${cap.id}`);
    const panel = await screen.findByRole('region', { name: 'Capture' });
    await userEvent.click(within(panel).getByRole('link', { name: 'Close' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(router.state.location.pathname).toBe('/library');
    expect(screen.queryByRole('region', { name: 'Capture' })).not.toBeInTheDocument();
  });

  it('a capture search result opens the panel when the capture made no item', async () => {
    const cap = await seed();
    const router = renderAt('/library');
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search' }), '9.5 days');
    const results = await screen.findByRole('list', { name: 'Search results' });
    const link = await within(results).findByRole('link', { name: /I have 9.5 days left/ });
    await waitFor(() => expect(link).toHaveAttribute('href', `/library?capture=${cap.id}`));
    await userEvent.click(link);
    await waitFor(() => expect(router.state.location.search).toBe(`?capture=${cap.id}`));
    expect(await screen.findByRole('region', { name: 'Capture' })).toBeVisible();
  });

  it('says so when the capture is gone', async () => {
    renderAt('/library?capture=00000000-0000-4000-8000-00000000dead');
    const panel = await screen.findByRole('region', { name: 'Capture' });
    expect(within(panel).getByText('This capture is no longer here.')).toBeVisible();
  });
});
