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
import { baseRecord, newItem, save } from '../../lib/db/repository';
import { updateSettingsData } from '../../lib/db/settings';
import { followUpSchema, type Brief, type Item } from '../../lib/schemas/records';
import { AppLockProvider } from '../applock/AppLockProvider';
import { buildTaskEntries } from './useToday';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);
const T1 = '00000000-0000-4000-8000-0000000000b1';
const T2 = '00000000-0000-4000-8000-0000000000b2';
const T3 = '00000000-0000-4000-8000-0000000000b3';
const EV = '00000000-0000-4000-8000-0000000000e1';

function renderAt(path: string, width = 390) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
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
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-07-15T06:30:00Z')); // 07:30 in Dublin (test TZ is UTC: 06:30 local)
  localStorage.clear();
  await db().delete();
  const d = db();
  await save(d, 'items', {
    ...newItem(U, {
      type: 'task',
      title: 'Call plumber',
      due_at: '2026-07-15T09:00:00.000Z',
      carry_count: 3,
    }),
    id: T1,
  });
  await save(d, 'items', {
    ...newItem(U, { type: 'task', title: 'Send invoice', due_at: '2026-07-14T16:00:00.000Z' }),
    id: T2,
  });
  await save(d, 'items', { ...newItem(U, { type: 'task', title: 'Read contract' }), id: T3 });
  await save(d, 'items', {
    ...newItem(U, {
      type: 'event',
      title: 'Dentist',
      calendar: 'personal',
      start_at: '2026-07-15T14:00:00.000Z',
      end_at: '2026-07-15T14:30:00.000Z',
    }),
    id: EV,
  });
  d.close();
});
afterEach(() => {
  vi.useRealTimers();
});

const brief = (): Brief => ({
  ...baseRecord(U),
  local_date: '2026-07-15',
  status: 'ok',
  model: 'claude-sonnet-5-5',
  cost_eur: 0.01,
  content: {
    reflection: 'Yesterday you cleared four tasks. Today is busy around lunch.',
    top3: [
      {
        item_id: T1,
        title: 'Call plumber',
        why: 'slipped 3 times',
        minutes: 15,
        slot: { start: '08:00', end: '08:15' },
      },
      { item_id: T2, title: 'Send invoice', why: 'overdue', minutes: 60, slot: null },
    ],
    also_today: [T3],
    prep: [],
    plan: null,
  },
});

const headings = () =>
  screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent?.trim());

async function seedQuestions(n: number) {
  const d = db();
  for (let i = 1; i <= n; i++)
    await save(
      d,
      'follow_ups',
      followUpSchema.parse({
        ...baseRecord(U),
        capture_id: null,
        note_id: null,
        item_id: null,
        question: `Question ${i}?`,
        options: ['Yes', 'No'],
        status: 'open',
        answer: null,
        round: 1,
      }),
    );
  d.close();
}

describe('Today in three sections (Task 20.5)', () => {
  it('three sections in order', async () => {
    await seedQuestions(1);
    renderAt('/today');
    await screen.findByRole('list', { name: "Today's events" });
    await screen.findByRole('list', { name: 'Suggestions' });
    expect(headings()).toEqual(['Events', 'Tasks', 'Suggestions']);
  });

  it('Events header links to Calendar, even with no events', async () => {
    renderAt('/today');
    const link = await screen.findByRole('link', { name: 'Calendar ›' });
    expect(link).toHaveAttribute('href', '/calendar');
    expect(screen.queryByRole('link', { name: 'Calendar' })).not.toBeInTheDocument();
  });

  it('event shows its prep line', async () => {
    const d = db();
    const b = brief();
    await save(d, 'briefs', {
      ...b,
      content: {
        ...b.content,
        prep: [
          {
            text: 'Leave by 13:30 for the dentist',
            send_at: '2026-07-15T12:00:00.000Z',
            item_id: EV,
          },
        ],
      },
    });
    d.close();
    renderAt('/today');
    const events = await screen.findByRole('list', { name: "Today's events" });
    expect(within(events).getByText('Dentist')).toBeInTheDocument();
    expect(within(events).getByText('Leave by 13:30 for the dentist')).toBeInTheDocument();
  });

  it('plan lines that match no event are one footnote under Events', async () => {
    const d = db();
    const b = brief();
    await save(d, 'briefs', {
      ...b,
      content: {
        ...b.content,
        plan: {
          prepare_now: ['Pack your training bag'],
          clashes: [],
          surfacing: [],
          reading: null,
          left_out: null,
        },
      },
    });
    d.close();
    renderAt('/today');
    expect(
      await screen.findByText('From your plan: Prepare: Pack your training bag'),
    ).toBeVisible();
  });

  it('plan footnote links ready and read items, and is hidden in the glance panel', async () => {
    const d = db();
    const b = brief();
    await save(d, 'briefs', {
      ...b,
      content: {
        ...b.content,
        plan: {
          prepare_now: [],
          clashes: [],
          surfacing: [{ item_id: T3, title: 'Book flights' }],
          reading: { item_id: T1, title: 'Long read' },
          left_out: null,
        },
      },
    });
    d.close();
    renderAt('/today');
    expect(await screen.findByRole('link', { name: 'Ready today: Book flights' })).toHaveAttribute(
      'href',
      `/library/item/${T3}`,
    );
    expect(screen.getByRole('link', { name: 'Read: Long read' })).toHaveAttribute(
      'href',
      `/library/item/${T1}`,
    );
  });

  it('the glance panel has no plan footnote', async () => {
    const d = db();
    const b = brief();
    await save(d, 'briefs', {
      ...b,
      content: {
        ...b.content,
        plan: { prepare_now: ['Pack'], clashes: [], surfacing: [], reading: null, left_out: null },
      },
    });
    d.close();
    renderAt('/library', 1440);
    const glance = await screen.findByLabelText('Today at a glance');
    await within(glance).findByRole('list', { name: 'Tasks' });
    expect(within(glance).queryByText(/From your plan/)).not.toBeInTheDocument();
  });

  it('Undo stays after the last suggestion is dismissed, and brings the card back', async () => {
    const d = db();
    await save(
      d,
      'items',
      newItem(U, { type: 'event', title: 'Maybe drinks', status: 'suggested' }),
    );
    d.close();
    const user = userEvent.setup();
    renderAt('/today');
    const list = await screen.findByRole('list', { name: 'Suggestions' });
    await user.click(await within(list).findByRole('button', { name: /^Dismiss/ }));
    await waitFor(() =>
      expect(screen.queryByRole('list', { name: 'Suggestions' })).not.toBeInTheDocument(),
    );
    const undo = await screen.findByRole('button', { name: 'Undo' });
    await user.click(undo);
    expect(await screen.findByRole('list', { name: 'Suggestions' })).toBeInTheDocument();
  });

  it('no plan footnote without plan lines', async () => {
    const d = db();
    await save(d, 'briefs', brief());
    d.close();
    renderAt('/today');
    await screen.findByRole('list', { name: "Today's events" });
    expect(screen.queryByText(/From your plan/)).not.toBeInTheDocument();
  });

  it('Tasks shows done count and N more', async () => {
    const d = db();
    await d.items.where('type').equals('task').delete();
    for (let n = 1; n <= 7; n++)
      await save(
        d,
        'items',
        newItem(U, {
          type: 'task',
          title: `Chore ${n}`,
          due_at: '2026-07-15T10:00:00.000Z',
          ...(n <= 2 ? { status: 'done', completed_at: '2026-07-15T06:00:00.000Z' } : {}),
        }),
      );
    d.close();
    const user = userEvent.setup();
    renderAt('/today');
    const tasks = await screen.findByRole('list', { name: 'Tasks' });
    expect(await screen.findByText('2 done')).toBeInTheDocument();
    // Seven tasks, five shown.
    expect(within(tasks).getAllByRole('listitem')).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: '2 more' }));
    expect(
      within(screen.getByRole('list', { name: 'Tasks' })).getAllByRole('listitem'),
    ).toHaveLength(7);
  });

  it('Tasks orders Top 3 (pinned first), then due today, then overdue', async () => {
    const d = db();
    await d.items.update(T3, { top3_date: '2026-07-15' });
    d.close();
    renderAt('/today');
    const tasks = await screen.findByRole('list', { name: 'Tasks' });
    expect(
      within(tasks)
        .getAllByRole('listitem')
        .map((li) => li.textContent?.replace(/Overdue|Block.*|No free slot today/g, '').trim()),
    ).toEqual(['Read contract', 'Send invoice', 'Call plumber']);
  });

  it('yesterday’s unfinished tasks show as overdue in Tasks (carry-over)', async () => {
    const d = db();
    await save(d, 'items', {
      ...newItem(U, { type: 'task', title: 'Left from yesterday', top3_date: '2026-07-14' }),
    });
    d.close();
    renderAt('/today');
    const tasks = await screen.findByRole('list', { name: 'Tasks' });
    for (const title of [/Left from yesterday/, /Send invoice/])
      expect(within(tasks).getByText(title).closest('li')).toHaveTextContent('Overdue');
    expect(screen.queryByRole('list', { name: 'From yesterday' })).not.toBeInTheDocument();
  });

  it('at most two suggestion cards and All N link', async () => {
    await seedQuestions(4);
    renderAt('/today');
    const list = await screen.findByRole('list', { name: 'Suggestions' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'All 4 ›' })).toHaveAttribute('href', '/suggestions');
  });

  it('with no suggestions, a quiet row leads to Done by Airhead (final review I4)', async () => {
    renderAt('/today');
    expect(
      await screen.findByRole('link', { name: 'Nothing needs you · Done by Airhead' }),
    ).toHaveAttribute('href', '/suggestions/done');
    expect(screen.getByRole('heading', { name: 'Suggestions' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Suggestions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^All \d/ })).not.toBeInTheDocument();
  });

  it('no brief, location picker, carry-over, leave counter, Scout or Evening review on Today', async () => {
    const d = db();
    await save(d, 'briefs', brief());
    d.close();
    renderAt('/today');
    await screen.findByRole('list', { name: 'Tasks' });
    expect(screen.queryByLabelText('Morning brief')).not.toBeInTheDocument();
    expect(screen.queryByText(/Yesterday you cleared four tasks/)).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Where are you working?' })).not.toBeInTheDocument();
    expect(screen.queryByText('From yesterday')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Leave: .* left/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Leave' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Ideas from Scout' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Evening review' })).not.toBeInTheDocument();
  });

  it('Scout ideas get their own section below Suggestions when the Lab is on', async () => {
    const d = db();
    await updateSettingsData(d, U, { labs: { scout: true } });
    await d.suggestions.put({
      ...baseRecord(U),
      run_id: null,
      kind: 'web',
      title: 'Jazz at the Sugar Club',
      body: null,
      source_url: null,
      proposed: null,
      status: 'open',
    });
    d.close();
    await seedQuestions(1);
    renderAt('/today');
    await screen.findByRole('list', { name: 'Suggestions' });
    await waitFor(() =>
      expect(headings()).toEqual(['Events', 'Tasks', 'Suggestions', 'Scout ideas']),
    );
  });

  it('the desktop panel shows Today at a glance', async () => {
    renderAt('/library', 1440);
    const glance = await screen.findByLabelText('Today at a glance');
    expect(within(glance).getByRole('list', { name: 'Tasks' })).toBeInTheDocument();
  });
});

describe('buildTaskEntries grouping (Task 20.5)', () => {
  const task = (title: string, extra: Partial<Item> = {}): Item =>
    newItem(U, { type: 'task', title, ...extra });
  it('Top 3 first, then due today, then overdue, when more than three compete', () => {
    const top = [task('A', { top3_date: '2026-07-15' }), task('B', { top3_date: '2026-07-15' })];
    const today1 = task('Today late', { due_at: '2026-07-15T15:00:00.000Z' });
    const today2 = task('Today early', { due_at: '2026-07-15T08:00:00.000Z' });
    const over1 = task('Overdue new', { due_at: '2026-07-14T10:00:00.000Z' });
    const over2 = task('Overdue old', { due_at: '2026-07-10T10:00:00.000Z' });
    const yest = task('Yesterday pick', { top3_date: '2026-07-14' });
    const entries = buildTaskEntries(
      [over1, today1, ...top, over2, today2, yest],
      top.map((item) => ({ item, why: null, slot: null, minutes: 30 })),
      [],
      '2026-07-15',
      'UTC',
    );
    expect(entries.map((e) => e.item.title)).toEqual([
      'A',
      'B',
      'Today early',
      'Today late',
      'Overdue old',
      'Overdue new',
      'Yesterday pick',
    ]);
    expect(entries.map((e) => e.overdue)).toEqual([false, false, false, false, true, true, true]);
  });
});
