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
import { createFact } from '../../lib/db/facts';
import { createFolder, ensureSeedFolders, seedFolderId } from '../../lib/db/folders';
import { createNote } from '../../lib/db/notes';
import { baseRecord, newCapture, newItem, save } from '../../lib/db/repository';
import { pageSchema, type FollowUp, type Item } from '../../lib/schemas/records';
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

const question = (fields: Partial<FollowUp>) =>
  save(db(), 'follow_ups', {
    ...baseRecord(U),
    capture_id: null,
    note_id: null,
    item_id: null,
    question: 'Who was it with?',
    options: ['Sam', 'Pat'],
    status: 'open',
    answer: null,
    round: 1,
    ...fields,
  });

const link = (from: string, to: string, reason: string | null = null) =>
  save(db(), 'item_links', {
    ...baseRecord(U),
    from_item_id: from,
    to_item_id: to,
    kind: 'related',
    reason,
    confidence: null,
    created_by: 'ai',
  });

async function seedNote(fields: Partial<Item> = {}) {
  const d = db();
  const capture = await save(
    d,
    'captures',
    newCapture(U, {
      text: 'chat with  Sam re budget\n(rough)',
      captured_at: '2026-12-09T08:00:00.000Z',
    }),
  );
  const item = await save(
    d,
    'items',
    newItem(U, { type: 'idea', title: 'Budget chat', capture_id: capture.id, ...fields }),
  );
  d.close();
  return { capture, item };
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
  const d = db();
  await ensureSeedFolders(d, U, { pulled: true });
  d.close();
});

describe('Item page: properties (Task 21.7)', () => {
  it('properties show When, People, About, Tags and Folder in order', async () => {
    const d = db();
    const garden = await save(d, 'topics', { ...baseRecord(U), name: 'Money' });
    d.close();
    const { item } = await seedNote({
      folder_id: WORK,
      about: 'Q1 budget',
      topic_ids: [garden.id],
      data: { mentions: [{ kind: 'person', name: 'Sam' }] },
    });
    renderAt(`/library/item/${item.id}`);
    const props = await screen.findByRole('list', { name: 'Properties' });
    await within(props).findByText('Q1 budget');
    await within(props).findByText('Work');
    await within(props).findByText('Money');
    const rows = within(props)
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '');
    expect(rows.map((r) => r.split(/(?=[A-Z0-9])/)[0])).toEqual([
      'When',
      'People',
      'About',
      'Tags',
      'Folder',
    ]);
    // When falls back to the capture time.
    expect(rows[0]).toContain('9 Dec 2026');
    expect(rows[1]).toContain('Sam');
    expect(rows[3]).toContain('Money');
    expect(rows[4]).toContain('Work');
  });

  it('proposed values show Suggested by Airhead and Looks right confirms them', async () => {
    const { item } = await seedNote({ meta_status: 'proposed', about: 'Budget talk' });
    renderAt(`/library/item/${item.id}`);
    expect(await screen.findByText('Suggested by Airhead')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    await waitFor(async () =>
      expect((await db().items.get(item.id))?.meta_status).toBe('confirmed'),
    );
    await waitFor(() => expect(screen.queryByText('Suggested by Airhead')).not.toBeInTheDocument());
  });

  it('editing About saves it and confirms the metadata', async () => {
    const { item } = await seedNote({ meta_status: 'proposed' });
    renderAt(`/library/item/${item.id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit About' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit About' });
    await userEvent.type(within(sheet).getByLabelText('About'), 'Next year’s budget');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(async () =>
      expect(await db().items.get(item.id)).toMatchObject({
        about: 'Next year’s budget',
        meta_status: 'confirmed',
      }),
    );
  });

  it('breadcrumb shows the folder path', async () => {
    const d = db();
    const clients = await createFolder(d, U, 'Clients', WORK);
    d.close();
    const { item } = await seedNote({ folder_id: clients.id });
    renderAt(`/library/item/${item.id}`);
    const crumbs = await screen.findByRole('navigation', { name: 'Breadcrumb' });
    expect(await within(crumbs).findByRole('link', { name: 'Clients' })).toHaveAttribute(
      'href',
      `/library/folder/${clients.id}`,
    );
    expect(within(crumbs).getByRole('link', { name: 'Work' })).toBeVisible();
    expect(within(crumbs).getByRole('link', { name: 'Library' })).toBeVisible();
  });

  it('What you wrote shows the capture text unchanged', async () => {
    const { item } = await seedNote();
    renderAt(`/library/item/${item.id}`);
    const wrote = await screen.findByRole('list', { name: 'What you wrote' });
    expect(wrote.textContent).toContain('chat with  Sam re budget\n(rough)');
  });

  it('a person on the People row opens /library/pages/:id', async () => {
    const d = db();
    const page = pageSchema.parse({
      ...baseRecord(U),
      kind: 'person',
      key: 'sam',
      name: 'Sam',
      summary: '',
      facts: [],
      status: 'active',
      item_count: 1,
      last_item_at: null,
      summary_stale: false,
      summarised_at: null,
      rebuild_requested_at: null,
    });
    await d.pages.put(page);
    d.close();
    const { item } = await seedNote({ data: { mentions: [{ kind: 'person', name: 'Sam' }] } });
    const router = renderAt(`/library/item/${item.id}`);
    const props = await screen.findByRole('list', { name: 'Properties' });
    await userEvent.click(await within(props).findByRole('link', { name: 'Sam' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/library/pages/${page.id}`));
  });
});

describe('Item page: the one question (Task 21.7)', () => {
  it('at most one question, and Skip dismisses it', async () => {
    const { item } = await seedNote();
    await question({ item_id: item.id, question: 'Older?', created_at: '2026-12-01T00:00:00Z' });
    await question({ item_id: item.id, question: 'Who was it with?' });
    renderAt(`/library/item/${item.id}`);
    expect(await screen.findByRole('heading', { name: 'Airhead asks · optional' })).toBeVisible();
    expect(screen.getByText('Who was it with?')).toBeVisible();
    expect(screen.queryByText('Older?')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Skip: Who was it with?' }));
    expect(await screen.findByText('Older?')).toBeVisible();
  });

  it('answering sends the answer as a capture', async () => {
    const { item } = await seedNote();
    const f = await question({ item_id: item.id });
    renderAt(`/library/item/${item.id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Pat' }));
    await waitFor(async () => {
      const answer = (await db().captures.toArray()).find((c) => c.payload.follow_up_id === f.id);
      expect(answer?.text).toBe('Pat');
    });
    expect((await db().follow_ups.get(f.id))?.status).toBe('answered');
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Airhead asks · optional' })).toBeVisible(),
    );
  });
});

describe('Item page: Linked and Mentioned in (Task 21.7)', () => {
  it('Linked and Mentioned in show both directions with type labels', async () => {
    const { item } = await seedNote();
    const d = db();
    const task = await save(d, 'items', newItem(U, { type: 'task', title: 'Send the numbers' }));
    const meeting = await save(d, 'items', newItem(U, { type: 'meeting', title: 'Q1 review' }));
    d.close();
    await link(item.id, task.id, 'Same budget');
    await link(meeting.id, item.id);
    renderAt(`/library/item/${item.id}`);
    const linked = await screen.findByRole('list', { name: 'Linked' });
    expect(await within(linked).findByText('Send the numbers')).toBeVisible();
    expect(within(linked).getByText('Task · Same budget')).toBeVisible();
    const mentioned = screen.getByRole('list', { name: 'Mentioned in' });
    expect(within(mentioned).getByText('Q1 review')).toBeVisible();
    expect(within(mentioned).getByText('Meeting')).toBeVisible();
  });

  it('Remove hides a link', async () => {
    const { item } = await seedNote();
    const d = db();
    const task = await save(d, 'items', newItem(U, { type: 'task', title: 'Send the numbers' }));
    d.close();
    const l = await link(item.id, task.id);
    renderAt(`/library/item/${item.id}`);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove link to Send the numbers' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'Linked' })).not.toBeInTheDocument(),
    );
    expect((await db().item_links.get(l.id))?.deleted_at).toBeTruthy();
  });

  it('Link to adds a user link', async () => {
    const { item } = await seedNote();
    const d = db();
    const other = await save(d, 'items', newItem(U, { type: 'note', title: 'Holiday plans' }));
    d.close();
    renderAt(`/library/item/${item.id}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Link to…' }));
    const sheet = await screen.findByRole('dialog', { name: 'Link to…' });
    await userEvent.type(within(sheet).getByLabelText('Find a note'), 'holiday');
    await userEvent.click(await within(sheet).findByRole('button', { name: /Holiday plans/ }));
    const linked = await screen.findByRole('list', { name: 'Linked' });
    expect(await within(linked).findByText('Holiday plans')).toBeVisible();
    const [row] = (await db().item_links.toArray()).filter((x) => x.to_item_id === other.id);
    expect(row).toMatchObject({ from_item_id: item.id, created_by: 'user', kind: 'related' });
  });
});

describe('Note and fact pages (Task 21.7)', () => {
  it('a note page shows the same properties and links', async () => {
    const d = db();
    const { item: note } = await createNote(d, U, crypto.randomUUID(), {
      kind: 'typed',
      type: 'note',
      title: 'Standup',
    });
    const task = await save(d, 'items', newItem(U, { type: 'task', title: 'Fix the build' }));
    d.close();
    await link(note.id, task.id);
    await question({ note_id: note.id, question: 'What was it about?' });
    renderAt(`/notes/${note.id}`);
    expect(await screen.findByRole('navigation', { name: 'Breadcrumb' })).toBeVisible();
    // Folded above the editor; a tap opens it.
    await userEvent.click(await screen.findByText('Properties', { selector: 'summary' }));
    expect(await screen.findByRole('list', { name: 'Properties' })).toBeVisible();
    expect(await screen.findByText('What was it about?')).toBeVisible();
    expect(
      await within(await screen.findByRole('list', { name: 'Linked' })).findByText('Fix the build'),
    ).toBeVisible();
  });

  it('a fact page masks a secret value and Secret toggles it', async () => {
    const d = db();
    const fact = await createFact(d, U, { label: 'Door code', value: '4821#', secret: true });
    d.close();
    renderAt(`/library/item/${fact.id}`);
    const card = await screen.findByRole('group', { name: 'Quick fact: Door code' });
    expect(card).toHaveTextContent('••••');
    expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: /Secret/ }));
    await waitFor(async () => expect((await db().items.get(fact.id))?.data.secret).toBe(false));
    expect(await screen.findByText('4821#')).toBeVisible();
  });
});
