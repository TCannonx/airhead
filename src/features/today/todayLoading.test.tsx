import { render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/routes';
import { AuthProvider } from '../../lib/auth/AuthProvider';
import { LOCAL_USER_ID, localServices } from '../../lib/auth/localAuth';
import { DataProvider } from '../../lib/db/DataProvider';
import { openUserDb } from '../../lib/db/db';
import { baseRecord, save } from '../../lib/db/repository';
import { followUpSchema } from '../../lib/schemas/records';
import { AppLockProvider } from '../applock/AppLockProvider';

// The day never finishes loading in this file.
vi.mock('./useToday', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./useToday')>()),
  useToday: () => undefined,
}));

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('Today while the day loads (final review M3)', () => {
  it('shows no section, so Suggestions never jumps ahead of Events and Tasks', async () => {
    const d = db();
    await save(
      d,
      'follow_ups',
      followUpSchema.parse({
        ...baseRecord(U),
        capture_id: null,
        note_id: null,
        item_id: null,
        question: 'Which list?',
        options: ['Home', 'Work'],
        status: 'open',
        answer: null,
        round: 1,
      }),
    );
    d.close();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    render(
      <AuthProvider services={localServices()}>
        <DataProvider userId={U}>
          <AppLockProvider>
            <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/today'] })} />
          </AppLockProvider>
        </DataProvider>
      </AuthProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeInTheDocument();
    // Give the suggestions query time to resolve, as it would before a slow day load.
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByText('Which list?')).not.toBeInTheDocument();
  });
});
