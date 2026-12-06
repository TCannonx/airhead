import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import type { Services, SortingService } from '../../lib/auth/types';
import { createCapture } from '../../lib/db/captures';
import { createNote, saveDoc } from '../../lib/db/notes';
import { newCapture, newItem, save } from '../../lib/db/repository';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { SortProvider } from '../../lib/sort/SortProvider';
import { SyncContext } from '../../lib/sync/context';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

function setup(
  sorting: SortingService | undefined,
  path = '/library',
  syncNow: Mock<() => Promise<void>> = vi.fn(async () => {}),
) {
  const services: Services = { ...localServices(), sorting };
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  render(
    <AuthProvider services={services}>
      <DataProvider userId={U}>
        <SyncContext value={{ status: null, syncNow }}>
          <SortProvider syncWaitMs={50}>
            <AppLockProvider>
              <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
            </AppLockProvider>
          </SortProvider>
        </SyncContext>
      </DataProvider>
    </AuthProvider>,
  );
  return { syncNow };
}

const fakeSorting = (message = 'Sorted 1 capture.') => ({
  sortNow: vi.fn(async () => ({ ok: true, error_code: null, message })),
});

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('sorting triggers (Library → Unfiled)', () => {
  it('on app open with unsorted captures: syncs, sorts once, syncs again', async () => {
    const d = db();
    await createCapture(d, U, { text: 'ring the plumber' });
    d.close();
    const sorting = fakeSorting();
    const { syncNow } = setup(sorting);

    await waitFor(() => expect(sorting.sortNow).toHaveBeenCalledOnce());
    await waitFor(() => expect(syncNow).toHaveBeenCalledTimes(2));
    expect(syncNow.mock.invocationCallOrder[0]).toBeLessThan(
      sorting.sortNow.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('on app open with nothing waiting: no sorting call', async () => {
    const sorting = fakeSorting();
    setup(sorting);
    await screen.findByRole('heading', { level: 1, name: 'Library' });
    await new Promise((r) => setTimeout(r, 50));
    expect(sorting.sortNow).not.toHaveBeenCalled();
  });

  it('"Sort now" sorts on demand and shows the result', async () => {
    const d = db();
    await createCapture(d, U, { text: 'ring the plumber' });
    d.close();
    const sorting = fakeSorting('Sorted 3 captures.');
    setup(sorting);
    await waitFor(() => expect(sorting.sortNow).toHaveBeenCalledOnce()); // app open

    await userEvent.click(await screen.findByRole('button', { name: 'Sort now' }));
    await waitFor(() => expect(sorting.sortNow).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Sorted 3 captures.')).toBeVisible();
  });

  it('shows the plain message when sorting is not possible', async () => {
    const d = db();
    await createCapture(d, U, { text: 'x' });
    d.close();
    const sorting = {
      sortNow: vi.fn(async () => ({
        ok: false,
        error_code: 'cap_reached',
        message: 'This month’s AI limit has been reached.',
      })),
    };
    setup(sorting);
    await userEvent.click(await screen.findByRole('button', { name: 'Sort now' }));
    expect(await screen.findByText(/AI limit has been reached/)).toBeVisible();
  });

  it('a sync that never finishes does not stop sorting', async () => {
    const d = db();
    await createCapture(d, U, { text: 'ring the plumber' });
    d.close();
    const sorting = fakeSorting('Sorted 1 capture.');
    setup(
      sorting,
      '/library',
      vi.fn(() => new Promise<void>(() => {})),
    );
    await waitFor(() => expect(sorting.sortNow).toHaveBeenCalledOnce());
    expect(await screen.findByText('Sorted 1 capture.')).toBeVisible();
  });

  it('an error on the device shows a message instead of doing nothing', async () => {
    const d = db();
    await createCapture(d, U, { text: 'x' });
    d.close();
    const sorting = { sortNow: vi.fn(() => Promise.reject(new Error('boom'))) };
    setup(sorting);
    expect(await screen.findByText(/Sorting could not start on this device/)).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: 'Sort now' }));
    await waitFor(() => expect(sorting.sortNow).toHaveBeenCalledTimes(2));
  });

  it('"Sort now" is offered for a changed note even with no capture waiting (Task 11.0)', async () => {
    const d = db();
    const { item } = await createNote(d, U, '22222222-2222-4222-8222-222222222222', {
      type: 'note',
      kind: 'typed',
      title: '',
    });
    await saveDoc(d, '22222222-2222-4222-8222-222222222222', item.id, {
      html: '<p>need to send the report to Trevor by Friday</p>',
    });
    d.close();
    const sorting = fakeSorting('Looked at 1 note.');
    setup(sorting);
    await userEvent.click(await screen.findByRole('button', { name: 'Sort now' }));
    expect(await screen.findByText('Looked at 1 note.')).toBeVisible();
    // Opening the app with only a note waiting does not sort by itself.
    expect(sorting.sortNow).toHaveBeenCalledOnce();
  });

  it('local mode (no server): no Sort now button', async () => {
    const d = db();
    await createCapture(d, U, { text: 'x' });
    d.close();
    setup(undefined);
    await screen.findByRole('heading', { level: 1, name: 'Library' });
    expect(screen.queryByRole('button', { name: 'Sort now' })).not.toBeInTheDocument();
  });
});

describe('Unfiled and To flesh out (Task 20.6)', () => {
  it('Unfiled hidden when nothing waits', async () => {
    setup(undefined);
    await screen.findByRole('heading', { level: 1, name: 'Library' });
    await screen.findByRole('heading', { name: 'To flesh out' });
    expect(screen.queryByRole('heading', { name: 'Unfiled' })).not.toBeInTheDocument();
    expect(screen.queryByText('Nothing waiting. Everything is sorted.')).not.toBeInTheDocument();
  });

  it('a capture waiting as a suggestion card is not listed in Unfiled', async () => {
    const d = db();
    await save(d, 'captures', newCapture(U, { text: 'garden thing', status: 'needs_review' }));
    d.close();
    setup(undefined);
    await screen.findByRole('heading', { name: 'To flesh out' });
    expect(screen.queryByRole('heading', { name: 'Unfiled' })).not.toBeInTheDocument();
  });

  it('Unfiled shows a failed capture with Retry', async () => {
    const d = db();
    const c = await save(d, 'captures', newCapture(U, { text: 'ring the vet', status: 'failed' }));
    d.close();
    const sorting = fakeSorting();
    setup(sorting);
    const list = await screen.findByRole('list', { name: 'Unfiled' });
    expect(within(list).getByText('ring the vet')).toBeVisible();
    expect(within(list).getByText("Couldn't sort")).toBeVisible();
    await userEvent.click(within(list).getByRole('button', { name: 'Retry' }));
    await waitFor(async () => expect((await db().captures.get(c.id))?.status).toBe('unsorted'));
    await waitFor(() => expect(sorting.sortNow).toHaveBeenCalled());
  });

  it('after the last capture is filed it says so once, in place of the section', async () => {
    const d = db();
    await save(d, 'captures', newCapture(U, { text: 'ring the plumber' }));
    d.close();
    setup(undefined);
    const list = await screen.findByRole('list', { name: 'Unfiled' });
    await userEvent.click(within(list).getByRole('button', { name: 'Sort as Task' }));
    expect(await screen.findByText('Nothing waiting. Everything is sorted.')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Unfiled' })).not.toBeInTheDocument();
  });

  it('shows how many changed notes are waiting', async () => {
    const d = db();
    const { item } = await createNote(d, U, '22222222-2222-4222-8222-222222222222', {
      type: 'note',
      kind: 'typed',
      title: '',
    });
    await saveDoc(d, '22222222-2222-4222-8222-222222222222', item.id, {
      html: '<p>need to send the report to Trevor by Friday</p>',
    });
    d.close();
    setup(fakeSorting());
    expect(await screen.findByText('1 note changed and is waiting for Airhead.')).toBeVisible();
  });

  it('To flesh out lists workshop items', async () => {
    const d = db();
    await save(
      d,
      'items',
      newItem(U, { type: 'idea', title: 'Garden shed', data: { workshop: true } }),
    );
    d.close();
    setup(undefined);
    const flesh = await screen.findByRole('list', { name: 'To flesh out' });
    expect(await within(flesh).findByRole('link', { name: 'Garden shed' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/workshop\//),
    );
  });
});
