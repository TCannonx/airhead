import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { createCapture } from '../../lib/db/captures';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { createFolder, ensureSeedFolders, seedFolderId } from '../../lib/db/folders';
import { baseRecord, newItem, save } from '../../lib/db/repository';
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

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('Library folders and Recent (Task 21.4)', () => {
  it('Library seeds six folders on first open after the first pull', async () => {
    renderAt('/library');
    const list = await screen.findByRole('list', { name: 'Folders' });
    for (const name of ['Work', 'Home', 'People', 'Ideas', 'Reading list', 'Meetings']) {
      expect(await within(list).findByText(name)).toBeVisible();
    }
    await waitFor(async () => expect(await db().folders.count()).toBe(6));
    expect(await db().folders.get(seedFolderId(U, 1))).toMatchObject({ name: 'Work' });
  });

  it('folders list shows counts and up to three subfolder names', async () => {
    const d = db();
    await ensureSeedFolders(d, U, { pulled: true });
    const work = seedFolderId(U, 1);
    for (const name of ['Clients', 'Admin', 'Hiring', 'Travel'])
      await createFolder(d, U, name, work);
    await save(d, 'items', newItem(U, { type: 'task', title: 'Invoice', folder_id: work }));
    await save(d, 'items', newItem(U, { type: 'note', title: 'Plan', folder_id: work }));
    await save(d, 'items', newItem(U, { type: 'reading', title: 'Essay' }));
    d.close();
    renderAt('/library');
    const list = await screen.findByRole('list', { name: 'Folders' });
    expect(await within(list).findByText('2 items · Clients, Admin, Hiring')).toBeVisible();
    expect(within(list).getByText('1 unread')).toBeVisible();
    expect(within(list).getByRole('link', { name: /Work/ })).toHaveAttribute(
      'href',
      `/library/folder/${work}`,
    );
  });

  it('New folder creates a folder at the top level, or inside the chosen parent', async () => {
    const d = db();
    await ensureSeedFolders(d, U, { pulled: true });
    const work = seedFolderId(U, 1);
    const a = await createFolder(d, U, 'A', work);
    const b = await createFolder(d, U, 'B', a.id);
    d.close();
    renderAt('/library');
    const list = await screen.findByRole('list', { name: 'Folders' });

    await userEvent.click(within(list).getByRole('button', { name: 'New folder' }));
    let sheet = await screen.findByRole('dialog', { name: 'New folder' });
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Garden');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Create' }));
    await waitFor(async () =>
      expect((await db().folders.toArray()).find((f) => f.name === 'Garden')?.parent_id).toBeNull(),
    );

    await userEvent.click(within(list).getByRole('button', { name: 'New folder' }));
    sheet = await screen.findByRole('dialog', { name: 'New folder' });
    const parent = within(sheet).getByLabelText('Inside');
    const offered = within(parent)
      .getAllByRole('option')
      .map((o) => o.textContent);
    // B is already 3 deep, so nothing can go inside it; smart folders are not offered.
    expect(offered).toContain('Work');
    expect(offered).toContain('Work / A');
    expect(offered).not.toContain('Work / A / B');
    expect(offered).not.toContain('Ideas');
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Clients');
    await userEvent.selectOptions(parent, work);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Create' }));
    await waitFor(async () =>
      expect((await db().folders.toArray()).find((f) => f.name === 'Clients')?.parent_id).toBe(
        work,
      ),
    );
    expect(b.parent_id).toBe(a.id);
  });

  it('Recent shows date, folder and link count', async () => {
    const d = db();
    await ensureSeedFolders(d, U, { pulled: true });
    const work = seedFolderId(U, 1);
    const note = await save(
      d,
      'items',
      newItem(U, {
        type: 'note',
        title: 'Chat with Sam',
        folder_id: work,
        occurred_at: '2026-12-10T09:00:00Z',
      }),
    );
    const other = await save(d, 'items', newItem(U, { type: 'task', title: 'Follow up' }));
    await save(d, 'items', newItem(U, { type: 'fact', title: 'Door code' }));
    await save(d, 'item_links', {
      ...baseRecord(U),
      from_item_id: note.id,
      to_item_id: other.id,
      kind: 'related',
      reason: null,
      confidence: null,
      created_by: 'user',
    });
    d.close();
    renderAt('/library');
    const recent = await screen.findByRole('list', { name: 'Recent' });
    expect(await within(recent).findByText('10 Dec · Work · 1 link')).toBeVisible();
    expect(within(recent).getByText('Chat with Sam')).toBeVisible();
    expect(within(recent).queryByText('Door code')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All' })).toHaveAttribute('href', '/library/all');
  });

  it('All opens the full item list with its filters', async () => {
    const d = db();
    await save(d, 'items', newItem(U, { type: 'task', title: 'Buy paint' }));
    await save(d, 'items', newItem(U, { type: 'idea', title: 'Kite festival' }));
    d.close();
    renderAt('/library/all');
    const items = await screen.findByRole('list', { name: 'Items' });
    expect(await within(items).findByText('Buy paint')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Ideas' }));
    await waitFor(() => expect(within(items).queryByText('Buy paint')).not.toBeInTheDocument());
    expect(within(items).getByText('Kite festival')).toBeVisible();
    expect(screen.getByLabelText('Topic')).toBeVisible();
  });

  it('Unfiled still shows at the top when captures wait', async () => {
    const d = db();
    await createCapture(d, U, { text: 'ring the plumber' });
    d.close();
    renderAt('/library');
    const unfiled = await screen.findByRole('list', { name: 'Unfiled' });
    const folders = await screen.findByRole('list', { name: 'Folders' });
    expect(
      unfiled.compareDocumentPosition(folders) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Everything' })).not.toBeInTheDocument();
  });
});
