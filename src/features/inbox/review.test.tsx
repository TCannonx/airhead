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
import { newCapture, newItem, save } from '../../lib/db/repository';
import { AppLockProvider } from '../applock/AppLockProvider';

const U = LOCAL_USER_ID;
const db = () => openUserDb(U);

function renderInbox() {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  render(
    <AuthProvider services={localServices()}>
      <DataProvider userId={U}>
        <AppLockProvider>
          <RouterProvider
            router={createMemoryRouter(routes, { initialEntries: ['/suggestions'] })}
          />
        </AppLockProvider>
      </DataProvider>
    </AuthProvider>,
  );
}

/** What an AI batch leaves behind for an unsure capture. */
async function seedUnsure() {
  const d = db();
  const capture = await save(
    d,
    'captures',
    newCapture(U, { text: 'garden thing', status: 'needs_review' }),
  );
  const item = await save(
    d,
    'items',
    newItem(U, {
      type: 'idea',
      title: 'Garden thing',
      status: 'suggested',
      confidence: 0.4,
      capture_id: capture.id,
    }),
  );
  d.close();
  return { capture, item };
}

beforeEach(async () => {
  localStorage.clear();
  await db().delete();
});

describe('Suggestions → unsure items (Task 20.4)', () => {
  it('shows an unsure item as a card with Accept, not the capture in Unsorted', async () => {
    await seedUnsure();
    renderInbox();
    const review = await screen.findByRole('list', { name: 'Needs you' });
    expect(within(review).getByText('Garden thing')).toBeVisible();
    expect(within(review).getByText('Airhead filed it as idea but wasn’t sure.')).toBeVisible();
    expect(within(review).getByText('From your capture: "garden thing"')).toBeVisible();
    expect(
      await within(review).findByRole('button', { name: 'Accept: Garden thing' }),
    ).toBeVisible();
    // The capture waits as a card, so Unsorted is empty.
    expect(await screen.findByText('Nothing waiting. Everything is sorted.')).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Unsorted' })).not.toBeInTheDocument();
  });

  it('Accept keeps the type: no correction, capture sorted', async () => {
    const { capture, item } = await seedUnsure();
    renderInbox();
    const review = await screen.findByRole('list', { name: 'Needs you' });
    await userEvent.click(
      await within(review).findByRole('button', { name: 'Accept: Garden thing' }),
    );

    await waitFor(async () => expect((await db().items.get(item.id))?.status).toBe('open'));
    expect((await db().items.get(item.id))?.type).toBe('idea');
    expect(await db().corrections.count()).toBe(0);
    expect((await db().captures.get(capture.id))?.status).toBe('sorted');
  });

  it('Dismiss drops it, records a correction and settles the capture', async () => {
    const { capture, item } = await seedUnsure();
    renderInbox();
    const review = await screen.findByRole('list', { name: 'Needs you' });
    await userEvent.click(
      await within(review).findByRole('button', { name: 'Dismiss: Garden thing' }),
    );

    await waitFor(async () => expect((await db().captures.get(capture.id))?.status).toBe('sorted'));
    expect((await db().items.get(item.id))?.status).toBe('dropped');
    const [c] = await db().corrections.toArray();
    expect(c).toMatchObject({ capture_id: capture.id, from_value: { type: 'idea' } });
    expect((await db().captures.get(capture.id))?.status).toBe('sorted');
    expect(await screen.findByText('Nothing needs you')).toBeVisible();
  });

  it('Change opens the item to fix it by hand', async () => {
    const { item } = await seedUnsure();
    renderInbox();
    expect(await screen.findByRole('link', { name: 'Change: Garden thing' })).toHaveAttribute(
      'href',
      `/library/item/${item.id}`,
    );
  });

  it('a capture stays in review until its last unsure item is settled', async () => {
    const { capture } = await seedUnsure();
    const d = db();
    await save(
      d,
      'items',
      newItem(U, {
        type: 'note',
        title: 'Second guess',
        status: 'suggested',
        capture_id: capture.id,
      }),
    );
    d.close();
    renderInbox();
    const review = await screen.findByRole('list', { name: 'Needs you' });
    await userEvent.click(
      await within(review).findByRole('button', { name: 'Accept: Garden thing' }),
    );
    await waitFor(async () => {
      const resolved = (await db().items.toArray()).filter((i) => i.status === 'open');
      expect(resolved).toHaveLength(1);
    });
    expect((await db().captures.get(capture.id))?.status).toBe('needs_review');
  });

  it('date suggestions are cards here too', async () => {
    const d = db();
    await save(d, 'items', newItem(U, { type: 'event', title: 'Call Mark', status: 'suggested' }));
    d.close();
    renderInbox();
    const review = await screen.findByRole('list', { name: 'Needs you' });
    expect(await within(review).findByRole('button', { name: 'Accept: Call Mark' })).toBeVisible();
  });
});
