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
import { newItem, save } from '../../lib/db/repository';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);
const WORK = seedFolderId(U, 1);
const HOME = seedFolderId(U, 2);

function setup(path: string) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
  render(
    <AuthProvider services={localServices()}>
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

describe('Filing older notes (Task 21.8)', () => {
  it('Filing older notes shows how many are left and hides at zero', async () => {
    const d = db();
    const old = (title: string, fields = {}) =>
      save(d, 'items', { ...newItem(U, { type: 'note', title }), meta_status: null, ...fields });
    const a = await old('Boiler warranty papers');
    await old('Car tax');
    // Not counted: already filed, waiting for sorting, a list entry, deleted.
    await save(d, 'items', {
      ...newItem(U, { type: 'note', title: 'Filed' }),
      meta_status: 'confirmed',
    });
    await save(d, 'items', newItem(U, { type: 'note', title: 'Waiting' }));
    await old('Milk', { type: 'list_entry' });
    await old('Gone', { deleted_at: '2026-12-01T00:00:00.000Z' });
    setup('/settings/ai');
    expect(await screen.findByText('Filing older notes: 2 left')).toBeVisible();
    await d.items.update(a.id, { meta_status: 'confirmed' });
    expect(await screen.findByText('Filing older notes: 1 left')).toBeVisible();
    const rest = (await d.items.toArray()).filter((i) => i.meta_status == null && !i.deleted_at);
    await Promise.all(rest.map((i) => d.items.update(i.id, { meta_status: 'confirmed' })));
    await waitFor(() => expect(screen.queryByText(/Filing older notes/)).not.toBeInTheDocument());
    d.close();
  });
});

describe('Filing and questions settings (Task 21.6)', () => {
  it('Automatic saves filing.new_folders auto', async () => {
    const user = userEvent.setup();
    setup('/settings/ai');
    const group = await screen.findByRole('radiogroup', { name: 'New folders' });
    await user.click(within(group).getByRole('radio', { name: 'Automatic' }));
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data.filing).toEqual({
        enabled: true,
        new_folders: 'auto',
      }),
    );
    await user.click(screen.getByRole('switch', { name: /File captures into folders/ }));
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data.filing).toEqual({
        enabled: false,
        new_folders: 'auto',
      }),
    );
  });

  it('questions a day saves questions.daily_cap', async () => {
    const user = userEvent.setup();
    setup('/settings/ai');
    const field = await screen.findByLabelText('At most N questions a day');
    expect(field).toHaveValue(3);
    await user.clear(field);
    await user.type(field, '5');
    await user.tab();
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data.questions).toEqual({
        enabled: true,
        daily_cap: 5,
      }),
    );
    expect(screen.getByText('Questions only appear under Today › Suggestions.')).toBeVisible();
    await user.click(screen.getByRole('switch', { name: /Ask for missing details/ }));
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data.questions).toEqual({
        enabled: false,
        daily_cap: 5,
      }),
    );
  });
});

describe('Settings › Folders and quick facts (Task 21.6)', () => {
  it('moving a folder under its own child is not offered', async () => {
    const d = db();
    await ensureSeedFolders(d, U, { pulled: true });
    const clients = await createFolder(d, U, 'Clients', WORK);
    d.close();
    const user = userEvent.setup();
    setup('/settings/folders');
    const tree = await screen.findByRole('list', { name: 'Folders' });
    await within(tree).findByText('Clients');
    await user.click(within(tree).getByRole('button', { name: 'Move Work' }));
    const sheet = await screen.findByRole('dialog', { name: 'Move Work' });
    const offered = within(within(sheet).getByLabelText('Inside'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(offered).toContain('Top level');
    expect(offered).toContain('Home');
    expect(offered).not.toContain('Work / Clients');
    expect(offered).not.toContain('Work');
    await user.selectOptions(within(sheet).getByLabelText('Inside'), HOME);
    await user.click(within(sheet).getByRole('button', { name: 'Move' }));
    await waitFor(async () => expect((await db().folders.get(WORK))?.parent_id).toBe(HOME));
    expect((await db().folders.get(clients.id))?.parent_id).toBe(WORK);
  });

  it('reorders, renames and deletes, and links to the quick facts', async () => {
    const d = db();
    await ensureSeedFolders(d, U, { pulled: true });
    d.close();
    const user = userEvent.setup();
    setup('/settings/folders');
    const tree = await screen.findByRole('list', { name: 'Folders' });
    await within(tree).findByText('Home');
    await user.click(within(tree).getByRole('button', { name: 'Move Home up' }));
    await waitFor(async () => {
      const [w, h] = await Promise.all([db().folders.get(WORK), db().folders.get(HOME)]);
      expect((h?.sort_order ?? 0) < (w?.sort_order ?? 0)).toBe(true);
    });

    await user.click(within(tree).getByRole('button', { name: 'Rename Home' }));
    const rename = await screen.findByRole('dialog', { name: 'Rename folder' });
    await user.clear(within(rename).getByLabelText('Name'));
    await user.type(within(rename).getByLabelText('Name'), 'House');
    await user.click(within(rename).getByRole('button', { name: 'Save' }));
    expect(await within(tree).findByText('House')).toBeVisible();

    // Smart folders can't be deleted.
    expect(within(tree).queryByRole('button', { name: 'Delete Ideas' })).not.toBeInTheDocument();
    await user.click(within(tree).getByRole('button', { name: 'Delete House' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete House?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect((await db().folders.get(HOME))?.deleted_at).toBeTruthy());

    expect(screen.getByRole('link', { name: /Quick facts/ })).toHaveAttribute(
      'href',
      '/library/facts',
    );
  });
});
