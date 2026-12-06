import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { updateSettingsData } from '../../lib/db/settings';
import { ALL_LABS_ON } from '../../test/labs';
import { openUserDb } from '../../lib/db/db';
import { baseRecord, newItem, save } from '../../lib/db/repository';
import { pageItemSchema, pageSchema, type Page } from '../../lib/schemas/records';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

function renderAt(path: string) {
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

function page(o: Partial<Page>): Page {
  return pageSchema.parse({
    ...baseRecord(U),
    kind: 'series',
    key: `k:${Math.random()}`,
    name: 'Training',
    summary: '',
    facts: [],
    status: 'active',
    item_count: 1,
    last_item_at: null,
    summary_stale: false,
    summarised_at: null,
    rebuild_requested_at: null,
    collated: {},
    ...o,
  });
}

async function seed() {
  const d = db();
  const training = await save(
    d,
    'items',
    newItem(U, { type: 'event', title: 'Training', start_at: '2026-11-11T08:00:00Z' }),
  );
  const p = await save(
    d,
    'pages',
    page({
      summary: 'Weekly training at the gym.',
      facts: [{ date: '2026-11-11', text: 'Brought boots' }],
    }),
  );
  await save(d, 'pages', page({ kind: 'person', name: 'Niamh' }));
  await save(d, 'pages', page({ kind: 'person', name: 'Waiting', status: 'pending_approval' }));
  await d.page_items.put(
    pageItemSchema.parse({
      ...baseRecord(U),
      page_id: p.id,
      item_id: training.id,
      note: 'The first one',
    }),
  );
  d.close();
  return { training, p };
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
  // Labs default off; these tests need the gated pages.
  await updateSettingsData(db(), U, { labs: ALL_LABS_ON });
});

describe('Library → Pages (Task 14.10)', () => {
  it('lists active pages by kind and opens one with its summary, facts and items', async () => {
    const { p } = await seed();
    const user = userEvent.setup();
    const router = renderAt('/library/pages');
    expect(await screen.findByRole('list', { name: 'Repeating events' })).toHaveTextContent(
      'Training',
    );
    expect(screen.getByRole('list', { name: 'People' })).toHaveTextContent('Niamh');
    expect(screen.queryByText('Waiting')).toBeNull();
    await user.click(screen.getByRole('link', { name: /Training/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/library/pages/${p.id}`));
    expect(await screen.findByText('Weekly training at the gym.')).toBeVisible();
    expect(screen.getByRole('list', { name: 'Facts' })).toHaveTextContent('Brought boots');
    expect(screen.getByRole('list', { name: 'Items' })).toHaveTextContent('The first one');
  });

  it('Rebuild, Rename and Archive change the page and queue it for sync', async () => {
    const { p } = await seed();
    const user = userEvent.setup();
    renderAt(`/library/pages/${p.id}`);
    await user.click(await screen.findByRole('button', { name: 'Rebuild' }));
    expect(await screen.findByText('Rebuild asked for: tonight.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Rebuild' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Club training');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Club training' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    await waitFor(async () => {
      const d = db();
      const row = await d.pages.get(p.id);
      const queued = await d.outbox.where('table').equals('pages').count();
      d.close();
      expect([row?.status, row?.name, !!row?.rebuild_requested_at]).toEqual([
        'archived',
        'Club training',
        true,
      ]);
      expect(queued).toBeGreaterThan(0);
    });
  });

  it('an item links to the pages it belongs to', async () => {
    const { training } = await seed();
    renderAt(`/library/item/${training.id}`);
    const list = await screen.findByRole('list', { name: 'Pages for this item' });
    expect(within(list).getByRole('link', { name: /Training/ })).toBeVisible();
  });
});

describe('Pages with the pages Lab off (spec §13, final review I3)', () => {
  async function seedOff() {
    const d = db();
    await updateSettingsData(d, U, { labs: { ...ALL_LABS_ON, pages: false } });
    const item = await save(d, 'items', newItem(U, { type: 'note', title: 'Coffee with Niamh' }));
    const person = await save(d, 'pages', page({ kind: 'person', name: 'Niamh' }));
    const topic = await save(d, 'pages', page({ kind: 'topic', name: 'Gardening' }));
    const series = await save(d, 'pages', page({ kind: 'series', name: 'Training' }));
    for (const pg of [person, series]) {
      await d.page_items.put(
        pageItemSchema.parse({ ...baseRecord(U), page_id: pg.id, item_id: item.id, note: null }),
      );
    }
    d.close();
    return { item, person, topic, series };
  }

  it('Library hides the Pages row, and shows it once the Lab is on', async () => {
    await updateSettingsData(db(), U, { labs: { ...ALL_LABS_ON, pages: false } });
    renderAt('/library');
    expect(await screen.findByRole('link', { name: /Topics/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: /^Pages/ })).not.toBeInTheDocument();
  });

  it('Library shows the Pages row with the Lab on', async () => {
    renderAt('/library');
    expect(await screen.findByRole('link', { name: /^Pages/ })).toHaveAttribute(
      'href',
      '/library/pages',
    );
  });

  it('a person page still opens, and goes back to Library', async () => {
    const { person } = await seedOff();
    renderAt(`/library/pages/${person.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Niamh' })).toBeVisible();
    expect(within(screen.getByRole('main')).getByRole('link', { name: /Library/ })).toHaveAttribute(
      'href',
      '/library',
    );
  });

  it('a topic page still opens', async () => {
    const { topic } = await seedOff();
    renderAt(`/library/pages/${topic.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Gardening' })).toBeVisible();
  });

  it('a series page goes to Labs', async () => {
    const { series } = await seedOff();
    const router = renderAt(`/library/pages/${series.id}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Labs' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/settings/labs');
  });

  it('the Pages index goes to Labs', async () => {
    await seedOff();
    renderAt('/library/pages');
    expect(await screen.findByRole('heading', { level: 1, name: 'Labs' })).toBeVisible();
  });

  it('an item links only to its person and topic pages', async () => {
    const { item } = await seedOff();
    renderAt(`/library/item/${item.id}`);
    const list = await screen.findByRole('list', { name: 'Pages for this item' });
    expect(within(list).getByRole('link', { name: /Niamh/ })).toBeVisible();
    expect(within(list).queryByRole('link', { name: /Training/ })).not.toBeInTheDocument();
  });
});
