import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { AppLockProvider } from '../applock/AppLockProvider';

const toastMs = vi.hoisted(() => ({ value: 8_000, undo: 8_000 }));
vi.mock('./toast', () => ({
  get TOAST_MS() {
    return toastMs.value;
  },
  get UNDO_TOAST_MS() {
    return toastMs.undo;
  },
}));

function renderAt(path: string) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <AuthProvider services={localServices()}>
      <DataProvider userId={LOCAL_USER_ID}>
        <AppLockProvider>
          <RouterProvider router={router} />
        </AppLockProvider>
      </DataProvider>
    </AuthProvider>,
  );
}
const db = () => openUserDb(LOCAL_USER_ID);

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});
afterEach(() => {
  toastMs.value = 8_000;
  toastMs.undo = 8_000;
});

describe('instant events on the Capture tab', () => {
  it('a clear date adds an event at once, with an Undo toast', async () => {
    renderAt('/capture');
    await userEvent.type(await screen.findByLabelText('Capture'), 'dentist tomorrow 3pm{Enter}');

    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent(/Saved\. Event added: \w{3} 15:00/);
    const [event] = await db().items.where('type').equals('event').toArray();
    expect(event).toMatchObject({ status: 'open', title: 'Dentist', calendar: 'personal' });

    await userEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect((await db().items.get(event?.id ?? ''))?.deleted_at).not.toBeNull();
  });

  it('instant event toast keeps Undo', async () => {
    renderAt('/capture');
    await userEvent.type(await screen.findByLabelText('Capture'), 'dentist tomorrow at 3pm{Enter}');
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Saved. Event added:');
    expect(within(toast).getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  it('the Undo toast disappears by itself (after UNDO_TOAST_MS)', async () => {
    toastMs.undo = 300;
    renderAt('/capture');
    await userEvent.type(await screen.findByLabelText('Capture'), 'dentist tomorrow 3pm{Enter}');
    expect(await screen.findByRole('status')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument(), {
      timeout: 2_000,
    });
  });

  it('the Undo toast does not use the shorter Saved time (final review M1)', async () => {
    toastMs.value = 100;
    renderAt('/capture');
    await userEvent.type(await screen.findByLabelText('Capture'), 'dentist tomorrow 3pm{Enter}');
    const toast = await screen.findByRole('status');
    await new Promise((r) => setTimeout(r, 400));
    expect(toast).toBeInTheDocument();
    expect(within(toast).getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  it('TOAST_MS is 4 seconds; the Undo toast keeps 8 (final review M1)', async () => {
    const real = await vi.importActual<typeof import('./toast')>('./toast');
    expect(real.TOAST_MS).toBe(4_000);
    expect(real.UNDO_TOAST_MS).toBe(8_000);
  });

  it('a fuzzy date makes a suggestion card on Today and the plain Saved toast', async () => {
    const view = renderAt('/capture');
    await userEvent.type(
      await screen.findByLabelText('Capture'),
      'sometime next week call the bank{Enter}',
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Saved. Airhead will file it');
    await waitFor(async () =>
      expect(await db().items.where('type').equals('event').count()).toBe(1),
    );
    view.unmount();

    renderAt('/today');
    const cards = await screen.findByRole('list', { name: 'Suggestions' });
    expect(within(cards).getByText(/Call the bank/)).toBeVisible();
    await userEvent.click(await within(cards).findByRole('button', { name: /^Accept/ }));
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'Suggestions' })).not.toBeInTheDocument(),
    );
    const [event] = await db().items.where('type').equals('event').toArray();
    expect(event?.status).toBe('open');
  });

  it('a suggestion can be dismissed', async () => {
    renderAt('/capture');
    await userEvent.type(await screen.findByLabelText('Capture'), 'maybe drinks Friday 6pm{Enter}');
    await waitFor(async () =>
      expect(await db().items.where('type').equals('event').count()).toBe(1),
    );
    renderAt('/today');
    const cards = (await screen.findAllByRole('list', { name: 'Suggestions' }))[0];
    await userEvent.click(
      await within(cards as HTMLElement).findByRole('button', { name: /^Dismiss/ }),
    );
    await waitFor(async () => {
      const [event] = await db().items.where('type').equals('event').toArray();
      expect(event?.status).toBe('dropped');
    });
    // The card reports back after the write; wait for it so no update lands after teardown.
    expect(
      await screen.findByText(/^Dismissed\. Airhead will learn from that\./),
    ).toBeInTheDocument();
  });
});
