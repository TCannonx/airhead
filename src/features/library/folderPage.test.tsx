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
import { createFolder, ensureSeedFolders, seedFolderId } from '../../lib/db/folders';
import { baseRecord, newItem, save } from '../../lib/db/repository';
import { pageSchema } from '../../lib/schemas/records';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);
const WORK = seedFolderId(U, 1);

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

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
  const d = db();
  await ensureSeedFolders(d, U, { pulled: true });
  d.close();
});

describe('Folder page (Task 21.6)', () => {
  it('a folder page lists subfolders then items newest first', async () => {
    const d = db();
    await createFolder(d, U, 'Clients', WORK);
    await save(
      d,
      'items',
      newItem(U, {
        type: 'note',
        title: 'Old',
        folder_id: WORK,
        occurred_at: '2026-11-01T09:00:00Z',
      }),
    );
    await save(
      d,
      'items',
      newItem(U, {
        type: 'task',
        title: 'New',
        folder_id: WORK,
        occurred_at: '2026-12-10T09:00:00Z',
      }),
    );
    await save(d, 'items', newItem(U, { type: 'task', title: 'Elsewhere' }));
    d.close();
    renderAt(`/library/folder/${WORK}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Work' })).toBeVisible();
    const subs = await screen.findByRole('list', { name: 'Subfolders' });
    expect(within(subs).getByText('Clients')).toBeVisible();
    const items = await screen.findByRole('list', { name: 'Items' });
    await within(items).findByText('New');
    expect(
      within(items)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual([expect.stringContaining('New'), expect.stringContaining('Old')]);
    expect(within(items).queryByText('Elsewhere')).not.toBeInTheDocument();
    expect(subs.compareDocumentPosition(items) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('breadcrumb shows the path', async () => {
    const d = db();
    const clients = await createFolder(d, U, 'Clients', WORK);
    const acme = await createFolder(d, U, 'Acme', clients.id);
    d.close();
    renderAt(`/library/folder/${acme.id}`);
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'Library' })).toHaveAttribute(
      'href',
      '/library',
    );
    expect(within(crumbs).getByRole('link', { name: 'Work' })).toHaveAttribute(
      'href',
      `/library/folder/${WORK}`,
    );
    expect(within(crumbs).getByRole('link', { name: 'Clients' })).toHaveAttribute(
      'href',
      `/library/folder/${clients.id}`,
    );
  });

  it('New subfolder is hidden at depth 3', async () => {
    const d = db();
    const clients = await createFolder(d, U, 'Clients', WORK);
    const acme = await createFolder(d, U, 'Acme', clients.id);
    d.close();
    renderAt(`/library/folder/${clients.id}`);
    expect(await screen.findByRole('button', { name: 'New subfolder' })).toBeVisible();
    renderAt(`/library/folder/${acme.id}`);
    await screen.findByRole('heading', { level: 1, name: 'Acme' });
    expect(screen.getAllByRole('button', { name: 'New subfolder' })).toHaveLength(1);
  });

  it('deleting a folder unfiles its items', async () => {
    const d = db();
    const clients = await createFolder(d, U, 'Clients', WORK);
    const note = await save(
      d,
      'items',
      newItem(U, { type: 'note', title: 'Acme', folder_id: clients.id }),
    );
    d.close();
    const router = renderAt(`/library/folder/${clients.id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete folder' }));
    const sheet = await screen.findByRole('dialog', { name: 'Delete Clients?' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete' }));
    await waitFor(async () =>
      expect((await db().folders.get(clients.id))?.deleted_at).toBeTruthy(),
    );
    expect((await db().items.get(note.id))?.folder_id ?? null).toBeNull();
    await waitFor(() => expect(router.state.location.pathname).toBe(`/library/folder/${WORK}`));
  });

  it('Rename changes the folder name', async () => {
    renderAt(`/library/folder/${WORK}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename' }));
    const sheet = await screen.findByRole('dialog', { name: 'Rename folder' });
    const field = within(sheet).getByLabelText('Name');
    await userEvent.clear(field);
    await userEvent.type(field, 'Job');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Job' })).toBeVisible();
  });

  it('a smart folder lists items by rule and cannot be deleted', async () => {
    const d = db();
    await save(d, 'items', newItem(U, { type: 'idea', title: 'Kite festival' }));
    await save(d, 'items', newItem(U, { type: 'task', title: 'Buy paint' }));
    d.close();
    renderAt(`/library/folder/${seedFolderId(U, 4)}`);
    const items = await screen.findByRole('list', { name: 'Items' });
    expect(await within(items).findByText('Kite festival')).toBeVisible();
    expect(within(items).queryByText('Buy paint')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete folder' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New subfolder' })).not.toBeInTheDocument();
  });

  it('People lists person pages, and a tap opens /library/pages/:id with the Pages Lab off', async () => {
    const d = db();
    const person = pageSchema.parse({
      ...baseRecord(U),
      kind: 'person',
      key: 'sam',
      name: 'Sam Byrne',
      summary: 'Works on the Acme account.',
      facts: [],
      status: 'active',
      item_count: 2,
      last_item_at: null,
      summary_stale: false,
      summarised_at: null,
      rebuild_requested_at: null,
    });
    await d.pages.put(person);
    await d.pages.put({ ...person, id: crypto.randomUUID(), name: 'Old pal', status: 'archived' });
    d.close();
    const router = renderAt(`/library/folder/${seedFolderId(U, 3)}`);
    const list = await screen.findByRole('list', { name: 'People' });
    expect(within(list).queryByText('Old pal')).not.toBeInTheDocument();
    await userEvent.click(await within(list).findByRole('link', { name: /Sam Byrne/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/library/pages/${person.id}`));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sam Byrne' })).toBeVisible();
  });
});
