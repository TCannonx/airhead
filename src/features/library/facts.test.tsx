import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { createFact } from '../../lib/db/facts';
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

async function seedFacts() {
  const d = db();
  const made = [];
  for (const [label, value, secret, uses] of [
    ['Wifi password', 'Blue-Fox-77', false, 9],
    ['Door code', '4821#', true, 7],
    ['Gate code', '9876*', false, 5],
    ['Bin day', 'Tuesday', false, 3],
    ['Locker', '12', false, 1],
  ] as const) {
    const f = await createFact(d, U, { label, value, secret });
    await d.items.update(f.id, { data: { ...f.data, uses } });
    made.push(f);
  }
  d.close();
  return made;
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('Quick facts in Library and search (Task 21.5)', () => {
  it('Library shows the 4 most used facts and All', async () => {
    await seedFacts();
    renderAt('/library');
    const section = await screen.findByRole('region', { name: 'Quick facts' });
    await within(section).findByText('Wifi password');
    for (const label of ['Wifi password', 'Door code', 'Gate code', 'Bin day']) {
      expect(within(section).getByText(label)).toBeVisible();
    }
    expect(within(section).queryByText('Locker')).not.toBeInTheDocument();
    await userEvent.click(within(section).getByRole('link', { name: 'All facts' }));
    const all = await screen.findByRole('list', { name: 'Quick facts' });
    expect(await within(all).findByText('Locker')).toBeVisible();
  });

  it('tapping a tile copies the value', async () => {
    await seedFacts();
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    renderAt('/library');
    const section = await screen.findByRole('region', { name: 'Quick facts' });
    await user.click(await within(section).findByRole('button', { name: /Wifi password/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Blue-Fox-77'));
    expect(await screen.findByText('Copied')).toBeVisible();
    await waitFor(async () => {
      const f = (await db().items.toArray()).find((i) => i.title === 'Wifi password');
      expect(f?.data.uses).toBe(10);
    });
  });

  it('a secret tile is masked until tapped', async () => {
    await seedFacts();
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    renderAt('/library');
    const section = await screen.findByRole('region', { name: 'Quick facts' });
    const tile = await within(section).findByRole('button', { name: /Door code/ });
    expect(tile).toHaveTextContent('••••');
    expect(section).not.toHaveTextContent('4821#');
    await user.click(tile);
    expect(tile).toHaveTextContent('4821#');
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('4821#'));
    // Let the use count land before the test's database goes away.
    await waitFor(async () => {
      const f = (await db().items.toArray()).find((i) => i.title === 'Door code');
      expect(f?.data.uses).toBe(8);
    });
  });

  it('New quick fact with Secret on saves data.secret true', async () => {
    renderAt('/library');
    const section = await screen.findByRole('region', { name: 'Quick facts' });
    await userEvent.click(within(section).getByRole('button', { name: 'New quick fact' }));
    const sheet = await screen.findByRole('dialog', { name: 'New quick fact' });
    await userEvent.type(within(sheet).getByLabelText('Label'), 'Alarm code');
    await userEvent.type(within(sheet).getByLabelText('Value'), '2468');
    await userEvent.click(within(sheet).getByRole('switch', { name: /Secret/ }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(async () => {
      const [f] = await db().items.toArray();
      expect(f).toMatchObject({
        type: 'fact',
        title: 'Alarm code',
        data: { value: '2468', secret: true, uses: 0 },
      });
    });
  });

  it('search shows a fact card, masked when secret', async () => {
    await seedFacts();
    renderAt('/library');
    const search = await screen.findByRole('searchbox', { name: 'Search' });
    await userEvent.type(search, 'door code');
    const card = await screen.findByRole('group', { name: 'Quick fact: Door code' });
    expect(card).toHaveTextContent('••••');
    expect(card).not.toHaveTextContent('4821#');
    expect(within(card).getByRole('button', { name: 'Copy Door code' })).toBeVisible();

    await userEvent.clear(search);
    await userEvent.type(search, 'Blue-Fox');
    const wifi = await screen.findByRole('group', { name: 'Quick fact: Wifi password' });
    expect(wifi).toHaveTextContent('Blue-Fox-77');
  });
});
