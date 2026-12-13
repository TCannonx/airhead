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
import { baseRecord, newCapture, newItem, save } from '../../lib/db/repository';
import { updateSettingsData } from '../../lib/db/settings';
import {
  aiActionSchema,
  followUpSchema,
  type AiAction,
  type FollowUp,
} from '../../lib/schemas/records';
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

async function seedQuestion(o: Partial<FollowUp> = {}) {
  const d = db();
  const f = await save(
    d,
    'follow_ups',
    followUpSchema.parse({
      ...baseRecord(U),
      capture_id: null,
      note_id: null,
      item_id: null,
      question: 'Who are the sandwiches for?',
      options: ['Family', 'Work'],
      status: 'open',
      answer: null,
      round: 1,
      ...o,
    }),
  );
  d.close();
  return f;
}

async function seedEvent() {
  const d = db();
  const cap = await save(
    d,
    'captures',
    newCapture(U, { text: 'Dentist with Anna Tuesday', status: 'needs_review' }),
  );
  const ev = await save(
    d,
    'items',
    newItem(U, { type: 'event', title: 'Dentist', status: 'suggested', capture_id: cap.id }),
  );
  d.close();
  return ev;
}

async function seedAction(o: Partial<AiAction> = {}) {
  const d = db();
  const row = await save(
    d,
    'ai_actions',
    aiActionSchema.parse({
      ...baseRecord(U),
      capture_id: null,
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
      ...o,
    }),
  );
  d.close();
  return row;
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('Suggestions (Task 20.4)', () => {
  it('filter Questions shows only question cards', async () => {
    await seedQuestion();
    await seedEvent();
    const user = userEvent.setup();
    renderAt('/suggestions');
    const list = await screen.findByRole('list', { name: 'Needs you' });
    expect(await within(list).findByText('Dentist')).toBeVisible();
    await user.click(screen.getByRole('radio', { name: 'Questions' }));
    await waitFor(() => expect(within(list).queryByText('Dentist')).toBeNull());
    expect(within(list).getByText('Who are the sandwiches for?')).toBeVisible();
    await user.click(screen.getByRole('radio', { name: 'Suggested' }));
    expect(await within(list).findByText('Dentist')).toBeVisible();
    expect(within(list).queryByText('Who are the sandwiches for?')).toBeNull();
  });

  it('Accept on a suggested event adds it to the calendar', async () => {
    const ev = await seedEvent();
    const user = userEvent.setup();
    renderAt('/suggestions');
    const list = await screen.findByRole('list', { name: 'Needs you' });
    // Every card says where it came from and why.
    expect(
      await within(list).findByText('From your capture: "Dentist with Anna Tuesday"'),
    ).toBeVisible();
    expect(within(list).getByText(/wasn’t sure about the date or time/)).toBeVisible();
    expect(await within(list).findByRole('link', { name: 'Change: Dentist' })).toHaveAttribute(
      'href',
      `/library/item/${ev.id}`,
    );
    await user.click(await within(list).findByRole('button', { name: 'Accept: Dentist' }));
    await waitFor(async () => expect((await db().items.get(ev.id))?.status).toBe('open'));
    expect(await screen.findByText('Nothing needs you')).toBeVisible();
  });

  it('Dismiss removes the card', async () => {
    const ev = await seedEvent();
    const user = userEvent.setup();
    renderAt('/suggestions');
    await user.click(await screen.findByRole('button', { name: 'Dismiss: Dentist' }));
    expect(await screen.findByText('Nothing needs you')).toBeVisible();
    expect((await db().items.get(ev.id))?.status).toBe('dropped');
    // A correction, so learn_rules never takes the dismissed event as a confirmed pick.
    await waitFor(async () => expect(await db().corrections.count()).toBe(1));
    const [c] = await db().corrections.toArray();
    expect(c).toMatchObject({
      capture_id: ev.capture_id,
      from_value: { type: 'event', title: 'Dentist' },
      to_value: { dismissed: true, reason: 'not wanted' },
    });
  });

  it('question card shows answer chips, not Accept', async () => {
    const f = await seedQuestion();
    const user = userEvent.setup();
    renderAt('/suggestions');
    const list = await screen.findByRole('list', { name: 'Needs you' });
    const chips = await within(list).findByRole('group', { name: 'Quick answers' });
    expect(within(chips).getByRole('button', { name: 'Work' })).toBeVisible();
    expect(within(list).queryByRole('button', { name: /^Accept/ })).toBeNull();
    expect(
      within(list).getByRole('button', { name: 'Skip: Who are the sandwiches for?' }),
    ).toBeVisible();
    await user.click(within(chips).getByRole('button', { name: 'Work' }));
    expect(
      await screen.findByText('Thanks. Airhead will use that the next time it sorts.'),
    ).toBeVisible();
    expect((await db().follow_ups.get(f.id))?.answer).toBe('Work');
  });

  it("bottom row counts this week's changes", async () => {
    for (let n = 0; n < 3; n++) await seedAction({ summary: `Change ${n}` });
    const old = new Date(Date.now() - 35 * 86_400_000).toISOString();
    const stale = await seedAction({ summary: 'Old change', created_at: old });
    // save() stamps updated_at; set it back to when it was applied, last month.
    const d = db();
    await d.ai_actions.update(stale.id, { updated_at: old });
    d.close();
    renderAt('/suggestions');
    const row = await screen.findByRole('link', {
      name: 'Done by Airhead this week · 3 changes · each can be undone',
    });
    expect(row).toHaveAttribute('href', '/suggestions/done');
  });

  it('Undo on the done page reverts the action', async () => {
    const d = db();
    await updateSettingsData(d, U, {
      work: { entitlement: 21, opening_used: { '2025-12-01': 11.5 } },
    });
    d.close();
    const a = await seedAction();
    const user = userEvent.setup();
    renderAt('/suggestions/done');
    const done = await screen.findByRole('list', { name: 'Done by Airhead' });
    expect(within(done).getByText('“I have 9.5 days left”')).toBeVisible();
    await user.click(
      within(done).getByRole('button', { name: 'Undo: Leave left set to 9.5 days' }),
    );
    expect(await screen.findByText('Nothing this week')).toBeVisible();
    const x = db();
    expect((await x.ai_actions.get(a.id))?.status).toBe('undone');
    expect((await x.settings.get(U))?.data.work).toEqual({ entitlement: 21 });
    x.close();
  });

  it('empty state still links to Done by Airhead (final review I4)', async () => {
    renderAt('/suggestions');
    expect(await screen.findByText('Nothing needs you')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Waiting to be filed' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Done by Airhead this week · no changes yet' }),
    ).toHaveAttribute('href', '/suggestions/done');
  });

  it('goes back to Today (final review M5)', async () => {
    renderAt('/suggestions');
    await screen.findByText('Nothing needs you');
    expect(within(screen.getByRole('main')).getByRole('link', { name: /Today/ })).toHaveAttribute(
      'href',
      '/today',
    );
  });

  it('a proposal waits for Accept; Change opens where to fix it', async () => {
    await seedAction({
      kind: 'update_work_setting',
      status: 'proposed',
      reason: 'Not sure enough to do this by itself',
      summary: 'Entitlement set to 23 days',
      before: { entitlement: null },
      after: { entitlement: 23 },
    });
    const user = userEvent.setup();
    renderAt('/suggestions');
    await user.click(screen.getByRole('radio', { name: 'Approve' }));
    const list = await screen.findByRole('list', { name: 'Needs you' });
    expect(await within(list).findByText('Not sure enough to do this by itself')).toBeVisible();
    expect(
      await within(list).findByRole('link', { name: 'Change: Entitlement set to 23 days' }),
    ).toHaveAttribute('href', '/settings/work');
    await user.click(
      await within(list).findByRole('button', { name: 'Accept: Entitlement set to 23 days' }),
    );
    await waitFor(async () =>
      expect((await db().settings.get(U))?.data.work).toEqual({ entitlement: 23 }),
    );
    expect(await screen.findByText('Nothing needs you')).toBeVisible();
  });

  it('a fact waits for one tap; Change opens Settings › Airhead and AI', async () => {
    const d = db();
    const f = await save(d, 'memory_facts', {
      ...baseRecord(U),
      text: 'Anna is my sister',
      category: 'person' as const,
      status: 'pending_approval' as const,
      source_capture_id: null,
      last_used_at: null,
    });
    d.close();
    const user = userEvent.setup();
    renderAt('/suggestions');
    const title = 'Remember: Anna is my sister';
    expect(await screen.findByRole('link', { name: `Change: ${title}` })).toHaveAttribute(
      'href',
      '/settings/ai',
    );
    await user.click(screen.getByRole('button', { name: `Accept: ${title}` }));
    await waitFor(async () => expect((await db().memory_facts.get(f.id))?.status).toBe('active'));
  });
});

describe('New-folder cards (Task 21.6)', () => {
  it('Accept on a folder card files the notes and the card disappears', async () => {
    const d = db();
    const a = await save(
      d,
      'items',
      newItem(U, { type: 'note', title: 'Acme quote', data: { proposed_folder: 'Work/Clients' } }),
    );
    const b = await save(
      d,
      'items',
      newItem(U, { type: 'note', title: 'Acme call', data: { proposed_folder: 'Work/Clients' } }),
    );
    d.close();
    renderAt('/suggestions');
    expect(await screen.findByText('New folder: Work/Clients')).toBeVisible();
    expect(
      screen.getByText('Airhead would file 2 notes here. It asks before making folders.'),
    ).toBeVisible();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Accept: New folder: Work/Clients' }),
    );
    await waitFor(() =>
      expect(screen.queryByText('New folder: Work/Clients')).not.toBeInTheDocument(),
    );
    const clients = (await db().folders.toArray()).find((f) => f.name === 'Clients');
    expect(clients).toBeDefined();
    for (const id of [a.id, b.id]) {
      expect(await db().items.get(id)).toMatchObject({
        folder_id: clients?.id,
        meta_status: 'confirmed',
      });
    }
  });

  it('Change files the notes in the edited path', async () => {
    const d = db();
    const a = await save(
      d,
      'items',
      newItem(U, { type: 'note', title: 'Roses', data: { proposed_folder: 'Home/Garden' } }),
    );
    d.close();
    renderAt('/suggestions');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Change: New folder: Home/Garden' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'New folder' });
    const field = within(sheet).getByLabelText('Folder');
    await userEvent.clear(field);
    await userEvent.type(field, 'Home/Flowers');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Create and file' }));
    await waitFor(async () => {
      const flowers = (await db().folders.toArray()).find((f) => f.name === 'Flowers');
      expect((await db().items.get(a.id))?.folder_id).toBe(flowers?.id);
    });
  });
});
