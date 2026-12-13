import { render, screen, within } from '@testing-library/react';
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
import { aiActionSchema } from '../../lib/schemas/records';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

function renderAt(path: string) {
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

async function seed(captured_at?: string) {
  const d = db();
  const cap = await save(
    d,
    'captures',
    newCapture(U, {
      text: 'Training on Tuesday. Remind me the day before',
      status: 'sorted',
      ...(captured_at ? { captured_at } : {}),
    }),
  );
  const ev = await save(
    d,
    'items',
    newItem(U, {
      type: 'event',
      title: 'Training',
      capture_id: cap.id,
      start_at: '2030-11-12T19:00:00.000Z',
      data: { quote: 'Training on Tuesday', reminder_offset_minutes: 1440 },
    }),
  );
  await save(
    d,
    'ai_actions',
    aiActionSchema.parse({
      ...baseRecord(U),
      capture_id: cap.id,
      kind: 'set_reminder',
      status: 'applied',
      reason: null,
      summary: 'Reminder 1 day before Training',
      quote: 'Remind me the day before',
      confidence: 0.9,
      payload: {},
      target_table: 'items',
      target_id: ev.id,
      before: { data: { quote: 'Training on Tuesday' } },
      after: { data: { quote: 'Training on Tuesday', reminder_offset_minutes: 1440 } },
    }),
  );
  const waiting = await save(d, 'captures', newCapture(U, { text: 'call mum' }));
  d.close();
  return { cap, ev, waiting };
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('What Airhead did, on captures and items (Task 12.3)', () => {
  it('the item page shows What Airhead did for a sorted capture; the item links, the action can be undone', async () => {
    const { ev } = await seed();
    const user = userEvent.setup();
    renderAt(`/library/item/${ev.id}`);
    expect(await screen.findByRole('heading', { name: 'What Airhead did' })).toBeVisible();
    // Under a day old, the receipt starts open on the item page (Task 21.7).
    const lines = await screen.findByRole('list', { name: 'What Airhead did' });
    expect(within(lines).getByText('from “Training on Tuesday”')).toBeVisible();
    expect(within(lines).getByText('from “Remind me the day before”')).toBeVisible();
    await user.click(
      within(lines).getByRole('button', { name: 'Undo: Reminder 1 day before Training' }),
    );
    expect(await within(lines).findByText('Undone: Reminder 1 day before Training')).toBeVisible();
  });

  it('Capture no longer lists captures or receipts', async () => {
    await seed();
    renderAt('/capture');
    await screen.findByLabelText('Capture');
    expect(screen.queryByText('What Airhead did')).not.toBeInTheDocument();
    expect(screen.queryByText('call mum')).not.toBeInTheDocument();
  });

  it('the item page shows the note it came from and its receipt', async () => {
    const { ev } = await seed();
    renderAt(`/library/item/${ev.id}`);
    const wrote = await screen.findByRole('list', { name: 'What you wrote' });
    expect(within(wrote).getByText('Training on Tuesday. Remind me the day before')).toBeVisible();
    const lines = await screen.findByRole('list', { name: 'What Airhead did' });
    expect(within(lines).getByText('Reminder 1 day before Training')).toBeVisible();
  });

  it('the receipt is one line after a day and expands on tap', async () => {
    const { ev } = await seed('2026-12-01T09:00:00.000Z');
    const user = userEvent.setup();
    renderAt(`/library/item/${ev.id}`);
    const line = await screen.findByText('What Airhead did · 1 Dec');
    expect(screen.queryByText('Reminder 1 day before Training')).not.toBeVisible();
    await user.click(line);
    expect(await screen.findByText('Reminder 1 day before Training')).toBeVisible();
  });

  it('Library Unfiled shows the receipt of a capture still waiting', async () => {
    await seed();
    const user = userEvent.setup();
    renderAt('/library');
    const list = await screen.findByRole('list', { name: 'Unfiled' });
    await user.click(await within(list).findByText('What Airhead did'));
    expect(within(list).getByText(/^Waiting for AI sorting/)).toBeVisible();
  });
});
